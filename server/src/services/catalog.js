import { ensureIndexes, productsCollection } from "../db/collections.js";
import { PRODUCT_TYPES, TEXT_FORMATS } from "../../../shared/constants.js";
import { SIZES } from "../config/limits.js";
import { readSetting } from "./settings.js";
import {
  ValidationError,
  array,
  boolean,
  imageUrl,
  integer,
  notFound,
  object,
  objectId,
  oneOf,
  slug,
  text,
} from "../lib/validate.js";

/**
 * Products, the admin's side of them and the shop's.
 *
 * Prices are integers in the store currency's minor unit. A product carries
 * no currency of its own: the store has one, set on the admin Store tab, and
 * every price is read in it. Changing the store currency does not convert
 * anything, and the admin page says so before it lets you.
 *
 * A software product has a list of versions, each with its own file on
 * UploadThing and its own changelog. The file keys never leave the server:
 * the shop sees the version, the changelog and the size, and the download
 * route looks the key up itself after checking the buyer owns it.
 */

const VERSION_SHAPE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}$/;

export function effectivePrice(product, now = new Date()) {
  const onSale =
    Number.isInteger(product.salePrice) &&
    product.salePrice < product.price &&
    (!(product.saleEndsAt instanceof Date) || product.saleEndsAt > now);
  return { amount: onSale ? product.salePrice : product.price, regular: product.price, onSale };
}

/** What a shopper may see of a product. */
export function publicProduct(product) {
  const price = effectivePrice(product);
  const out = {
    id: product._id.toString(),
    slug: product.slug,
    name: product.name,
    type: product.type,
    category: product.category,
    summary: product.summary,
    description: product.description,
    descriptionFormat: product.descriptionFormat,
    images: (product.images ?? []).map((image) => ({ url: image.url, alt: image.alt ?? "" })),
    price: price.amount,
    regularPrice: price.regular,
    onSale: price.onSale,
    saleEndsAt: price.onSale ? product.saleEndsAt ?? null : null,
    featured: product.featured === true,
    inStock: product.type === PRODUCT_TYPES.SOFTWARE || product.stock === null || product.stock > 0,
    stock: product.type === PRODUCT_TYPES.PHYSICAL ? product.stock : null,
    createdAt: product.createdAt,
  };
  if (product.type === PRODUCT_TYPES.SOFTWARE) {
    const versions = (product.versions ?? []).filter((v) => v.file?.key);
    const current = versions.find((v) => v.version === product.currentVersion) ?? versions[0] ?? null;
    out.software = {
      currentVersion: current?.version ?? null,
      changelog: current?.changelog ?? "",
      changelogFormat: current?.changelogFormat ?? TEXT_FORMATS.MARKDOWN,
      releasedAt: current?.releasedAt ?? null,
      fileSize: current?.file?.size ?? null,
      history: versions.map((v) => ({ version: v.version, releasedAt: v.releasedAt, changelog: v.changelog, changelogFormat: v.changelogFormat })),
    };
  }
  return out;
}

/** The admin sees everything except nothing is hidden here; file keys included, so files can be managed. */
export function adminProduct(product) {
  return { ...product, id: product._id.toString(), _id: undefined };
}

/* ------------------------------------------------------------------ *
 * Reading                                                             *
 * ------------------------------------------------------------------ */

const SORTS = {
  newest: { createdAt: -1 },
  "price-asc": { price: 1 },
  "price-desc": { price: -1 },
  name: { name: 1 },
  default: { sortOrder: 1, createdAt: -1 },
};

export async function listPublicProducts({ category, source, limit = 24, page = 1, sort = "default", q } = {}) {
  await ensureIndexes();
  const filter = { active: true };
  const { categories } = await readSetting("navigation");
  const hidden = categories.filter((c) => !c.visible).map((c) => c.slug);
  if (category) {
    if (hidden.includes(category)) return { items: [], total: 0 };
    filter.category = category;
  } else if (hidden.length) {
    filter.category = { $nin: hidden };
  }
  if (source === "featured") filter.featured = true;
  if (source === "sale") {
    filter.salePrice = { $ne: null };
    filter.$or = [{ saleEndsAt: null }, { saleEndsAt: { $gt: new Date() } }];
  }
  if (q) {
    // Escaped, so a search for "a.*" is the literal text and not a regex that walks the collection.
    const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$and = [{ $or: [{ name: pattern }, { summary: pattern }] }];
  }
  const products = await productsCollection();
  const order = source === "newest" ? SORTS.newest : SORTS[sort] ?? SORTS.default;
  const [items, total] = await Promise.all([
    products.find(filter).sort(order).skip((page - 1) * limit).limit(limit).toArray(),
    products.countDocuments(filter),
  ]);
  return { items: items.map(publicProduct), total };
}

export async function findPublicProduct(productSlug) {
  const products = await productsCollection();
  const product = await products.findOne({ slug: productSlug, active: true });
  if (!product) throw notFound("That product is not here");
  const { categories } = await readSetting("navigation");
  if (categories.some((c) => c.slug === product.category && !c.visible)) throw notFound("That product is not here");
  return product;
}

export async function listAdminProducts() {
  const products = await productsCollection();
  return (await products.find({}).sort({ sortOrder: 1, createdAt: -1 }).toArray()).map(adminProduct);
}

export async function getProduct(id) {
  const product = await (await productsCollection()).findOne({ _id: objectId(id) });
  if (!product) throw notFound("No product with that id");
  return product;
}

/* ------------------------------------------------------------------ *
 * Writing                                                             *
 * ------------------------------------------------------------------ */

function sanitizeProduct(body, existing) {
  const input = object(body);
  const type = existing?.type ?? oneOf(input.type, "type", Object.values(PRODUCT_TYPES));
  const price = integer(input.price, "price", { min: 0, max: 100_000_000_000 });
  const salePrice = input.salePrice === null || input.salePrice === "" || input.salePrice === undefined
    ? null
    : integer(input.salePrice, "salePrice", { min: 0, max: price });
  let saleEndsAt = null;
  if (salePrice !== null && input.saleEndsAt) {
    saleEndsAt = new Date(text(input.saleEndsAt, "saleEndsAt", { max: 40 }));
    if (Number.isNaN(saleEndsAt.getTime())) throw new ValidationError("The sale end date is not a date", "saleEndsAt");
  }

  const images = array(input.images ?? [], "images", { max: SIZES.imagesPerProduct }).map((entry, index) => {
    const image = object(entry, `images.${index}`);
    return {
      url: imageUrl(image.url, `images.${index}.url`, { optional: false }),
      key: text(image.key, `images.${index}.key`, { max: 200, pattern: /^[A-Za-z0-9._-]*$/ }),
      alt: text(image.alt, `images.${index}.alt`, { max: 200 }),
    };
  });

  return {
    slug: slug(input.slug),
    name: text(input.name, "name", { min: 1, max: 120 }),
    type,
    category: slug(input.category, "category", { max: 40 }),
    summary: text(input.summary, "summary", { max: 300 }),
    description: text(input.description, "description", { max: 50_000, multiline: true }),
    descriptionFormat: oneOf(input.descriptionFormat, "descriptionFormat", Object.values(TEXT_FORMATS), { fallback: TEXT_FORMATS.MARKDOWN }),
    images,
    price,
    salePrice,
    saleEndsAt,
    stock: type === PRODUCT_TYPES.PHYSICAL && input.stock !== null && input.stock !== "" && input.stock !== undefined
      ? integer(input.stock, "stock", { min: 0, max: 10_000_000 })
      : null,
    active: boolean(input.active, "active", { fallback: false }),
    featured: boolean(input.featured, "featured", { fallback: false }),
    sortOrder: integer(input.sortOrder, "sortOrder", { min: -100_000, max: 100_000, fallback: 0 }),
  };
}

async function assertCategoryExists(category) {
  const { categories } = await readSetting("navigation");
  if (!categories.some((c) => c.slug === category)) {
    throw new ValidationError("Pick one of the sections set up on the Navigation tab", "category");
  }
}

export async function createProduct(body, { by }) {
  await ensureIndexes();
  const fields = sanitizeProduct(body);
  await assertCategoryExists(fields.category);
  const now = new Date();
  const doc = { ...fields, versions: [], currentVersion: null, createdAt: now, updatedAt: now, createdBy: by, updatedBy: by };
  try {
    const result = await (await productsCollection()).insertOne(doc);
    return { ...doc, _id: result.insertedId };
  } catch (error) {
    if (error?.code === 11000) throw new ValidationError("Another product already uses that slug", "slug", 409);
    throw error;
  }
}

export async function updateProduct(id, body, { by }) {
  const existing = await getProduct(id);
  const fields = sanitizeProduct(body, existing);
  await assertCategoryExists(fields.category);
  try {
    await (await productsCollection()).updateOne({ _id: existing._id }, { $set: { ...fields, updatedAt: new Date(), updatedBy: by } });
  } catch (error) {
    if (error?.code === 11000) throw new ValidationError("Another product already uses that slug", "slug", 409);
    throw error;
  }
  return getProduct(id);
}

/** Products are hidden, not deleted, once anything has been sold: orders point at them. */
export async function deleteProduct(id, { hasOrders }) {
  const existing = await getProduct(id);
  const products = await productsCollection();
  if (hasOrders) {
    await products.updateOne({ _id: existing._id }, { $set: { active: false, updatedAt: new Date() } });
    return { deleted: false, hidden: true, product: existing };
  }
  await products.deleteOne({ _id: existing._id });
  return { deleted: true, hidden: false, product: existing };
}

/* ------------------------------------------------------------------ *
 * Software versions                                                   *
 * ------------------------------------------------------------------ */

export function sanitizeVersion(body) {
  const input = object(body);
  const file = object(input.file, "file");
  return {
    version: text(input.version, "version", { min: 1, max: 32, pattern: VERSION_SHAPE, message: "A version is letters, digits, dots and dashes, like 1.4.0" }),
    changelog: text(input.changelog, "changelog", { min: 1, max: 30_000, multiline: true }),
    changelogFormat: oneOf(input.changelogFormat, "changelogFormat", Object.values(TEXT_FORMATS), { fallback: TEXT_FORMATS.MARKDOWN }),
    file: {
      key: text(file.key, "file.key", { min: 1, max: 200, pattern: /^[A-Za-z0-9._-]+$/ }),
      name: text(file.name, "file.name", { min: 1, max: 200 }),
      size: integer(file.size, "file.size", { min: 0, max: 10 * 1024 ** 3, fallback: 0 }),
    },
  };
}

export async function addVersion(id, body, { by }) {
  const product = await getProduct(id);
  if (product.type !== PRODUCT_TYPES.SOFTWARE) throw new ValidationError("Only software products have versions", "type");
  const version = sanitizeVersion(body);
  if ((product.versions ?? []).some((v) => v.version === version.version)) {
    throw new ValidationError("That version is already there. Bump the number.", "version", 409);
  }
  const entry = { ...version, releasedAt: new Date(), releasedBy: by };
  await (await productsCollection()).updateOne(
    { _id: product._id },
    { $push: { versions: { $each: [entry], $position: 0 } }, $set: { currentVersion: version.version, updatedAt: new Date(), updatedBy: by } },
  );
  return getProduct(id);
}

export async function editVersion(id, version, body, { by }) {
  const product = await getProduct(id);
  const input = object(body);
  const index = (product.versions ?? []).findIndex((v) => v.version === version);
  if (index < 0) throw notFound("No such version");
  const set = { updatedAt: new Date(), updatedBy: by };
  if (input.changelog !== undefined) set[`versions.${index}.changelog`] = text(input.changelog, "changelog", { min: 1, max: 30_000, multiline: true });
  if (input.changelogFormat !== undefined) set[`versions.${index}.changelogFormat`] = oneOf(input.changelogFormat, "changelogFormat", Object.values(TEXT_FORMATS));
  if (input.current === true) set.currentVersion = version;
  await (await productsCollection()).updateOne({ _id: product._id }, { $set: set });
  return getProduct(id);
}

export async function removeVersion(id, version, { by }) {
  const product = await getProduct(id);
  const entry = (product.versions ?? []).find((v) => v.version === version);
  if (!entry) throw notFound("No such version");
  const remaining = product.versions.filter((v) => v.version !== version);
  await (await productsCollection()).updateOne(
    { _id: product._id },
    {
      $pull: { versions: { version } },
      $set: {
        currentVersion: product.currentVersion === version ? remaining[0]?.version ?? null : product.currentVersion,
        updatedAt: new Date(),
        updatedBy: by,
      },
    },
  );
  return { product: await getProduct(id), removedKey: entry.file?.key ?? null };
}
