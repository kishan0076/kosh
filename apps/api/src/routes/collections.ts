import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { slugify } from "@kosh/shared";
import { getStore, type ServerCollection, type ServerItem } from "../db/index.js";
import { ah, notFound } from "../errors.js";
import { requireUser, requireWrite } from "../auth/middleware.js";

export const collectionsRouter: Router = Router();
const COLORS = ["#4f46e5", "#14b8a6", "#f59e0b", "#ec4899", "#8b5cf6", "#0ea5e9"];
const randomSlug = () => randomUUID().replace(/-/g, "").slice(0, 22);

function toClient(c: ServerCollection) {
  const { userId: _u, ...rest } = c;
  return rest;
}

/** A slug for `name` that none of the user's other collections has. The app opens a collection at
 *  /collections/<slug>, so two collections with one name (or a name with no Latin letters, which slugifies
 *  to "") would otherwise share a URL and one of them could never be opened. */
async function uniqueSlug(uid: string, name: string, exceptId?: string): Promise<string> {
  const base = slugify(name) || "collection";
  const taken = new Set((await getStore().collections.find({ userId: uid })).filter((c) => c.id !== exceptId).map((c) => c.slug));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Lightweight read-only item view for a public collection page (no notes / owner-private fields). */
function publicItem(it: ServerItem) {
  return { title: it.title ?? it.url ?? "Untitled", kind: it.kind, linkType: it.linkType, url: it.url, tags: it.tags, summary: it.ai?.summary ?? it.description };
}

/* GET /collections/public/:slug — a shared collection, read-only, no auth */
collectionsRouter.get(
  "/collections/public/:slug",
  ah(async (req, res) => {
    const col = await getStore().collections.findOne({ publicSlug: String(req.params.slug), public: true });
    if (!col) throw notFound("This shared collection isn't available.");
    const items = (await getStore().items.find({ userId: col.userId, deletedAt: null }))
      .filter((i) => i.collections.includes(col.id))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(publicItem);
    res.json({ name: col.name, icon: col.icon, color: col.color, items });
  }),
);

collectionsRouter.get(
  "/collections",
  ah(async (req, res) => {
    const uid = requireUser(req);
    const cols = await getStore().collections.find({ userId: uid }, { sort: { order: 1 } });
    res.json({ collections: cols.map(toClient) });
  }),
);

collectionsRouter.post(
  "/collections",
  ah(async (req, res) => {
    const uid = requireWrite(req);
    const { name } = z.object({ name: z.string().min(1).max(80) }).parse(req.body);
    const count = await getStore().collections.count({ userId: uid });
    const col = await getStore().collections.create({
      userId: uid,
      name,
      slug: await uniqueSlug(uid, name),
      order: count + 1,
      color: COLORS[count % COLORS.length],
    } as Omit<ServerCollection, "id">);
    res.status(201).json({ collection: toClient(col) });
  }),
);

async function ownedCollection(uid: string, id: string): Promise<ServerCollection> {
  const c = await getStore().collections.findById(id);
  if (!c || c.userId !== uid) throw notFound("Collection not found.");
  return c;
}

collectionsRouter.patch(
  "/collections/:id",
  ah(async (req, res) => {
    const uid = requireWrite(req);
    const c = await ownedCollection(uid, String(req.params.id));
    const body = z.object({ name: z.string().min(1).max(80).optional(), color: z.string().max(20).optional() }).parse(req.body);
    const patch: Partial<ServerCollection> = {};
    if (body.name) {
      patch.name = body.name;
      patch.slug = await uniqueSlug(uid, body.name, c.id);
    }
    if (body.color) patch.color = body.color;
    const updated = await getStore().collections.updateById(c.id, patch);
    res.json({ collection: toClient(updated!) });
  }),
);

/* POST /collections/:id/share — toggle read-only public sharing ({ public: boolean }) */
collectionsRouter.post(
  "/collections/:id/share",
  ah(async (req, res) => {
    const uid = requireWrite(req);
    const c = await ownedCollection(uid, String(req.params.id));
    const { public: isPublic } = z.object({ public: z.boolean() }).parse(req.body);
    const patch: Partial<ServerCollection> = isPublic
      ? { public: true, publicSlug: c.publicSlug ?? randomSlug() }
      : { public: false, publicSlug: undefined };
    const updated = await getStore().collections.updateById(c.id, patch);
    res.json({ collection: toClient(updated!) });
  }),
);

collectionsRouter.delete(
  "/collections/:id",
  ah(async (req, res) => {
    const uid = requireWrite(req);
    const c = await ownedCollection(uid, String(req.params.id));
    // pull the collection id off every item
    const items = await getStore().items.find({ userId: uid });
    for (const i of items) if (i.collections.includes(c.id)) await getStore().items.updateById(i.id, { collections: i.collections.filter((x) => x !== c.id) });
    await getStore().collections.deleteById(c.id);
    res.json({ ok: true });
  }),
);

collectionsRouter.post(
  "/collections/:id/items",
  ah(async (req, res) => {
    const uid = requireWrite(req);
    const c = await ownedCollection(uid, String(req.params.id));
    const { itemId } = z.object({ itemId: z.string() }).parse(req.body);
    const item = await getStore().items.findById(itemId);
    if (!item || item.userId !== uid) throw notFound("Item not found.");
    if (!item.collections.includes(c.id)) await getStore().items.updateById(item.id, { collections: [...item.collections, c.id] });
    res.json({ ok: true });
  }),
);

collectionsRouter.delete(
  "/collections/:id/items/:itemId",
  ah(async (req, res) => {
    const uid = requireWrite(req);
    const c = await ownedCollection(uid, String(req.params.id));
    const item = await getStore().items.findById(String(req.params.itemId));
    if (!item || item.userId !== uid) throw notFound("Item not found.");
    await getStore().items.updateById(item.id, { collections: item.collections.filter((x) => x !== c.id) });
    res.json({ ok: true });
  }),
);
