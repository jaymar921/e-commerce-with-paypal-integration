import { UTApi } from "uploadthing/server";
import { uploadthingCredentials } from "./settings.js";

/**
 * UploadThing, for product photos, banners and software downloads.
 *
 * The token is entered on the admin Storage tab and kept sealed in the
 * database, so the API client is built from it on demand and rebuilt when
 * the admin saves a new one.
 *
 * Photos and banners are public by nature. Software files are different:
 * on a paid plan with private files switched on, they are stored private
 * and every download goes through a signed link that expires after
 * signedUrlSeconds. On the free plan the file URL itself is public but
 * unguessable, and is only ever handed to a buyer after the ownership
 * check. Private files are the recommendation for anything you sell.
 */

let client = null;

export async function storageClient() {
  const creds = await uploadthingCredentials();
  if (!creds.token) return null;
  if (!client || client.token !== creds.token) client = { token: creds.token, api: new UTApi({ token: creds.token }) };
  return client.api;
}

/** The app id is inside the v7 token, which is base64 JSON. Needed to build a public file URL. */
function appIdFromToken(token) {
  try {
    const parsed = JSON.parse(Buffer.from(token, "base64").toString("utf8"));
    return typeof parsed?.appId === "string" && /^[a-z0-9]+$/i.test(parsed.appId) ? parsed.appId : null;
  } catch {
    return null;
  }
}

/** A link the buyer's browser can fetch the file from. Short lived when the store uses private files. */
export async function downloadUrl(key) {
  const creds = await uploadthingCredentials();
  if (!creds.token) throw new Error("File storage is not set up");
  if (creds.privateFiles) {
    const api = await storageClient();
    const { ufsUrl } = await api.generateSignedURL(key, { expiresIn: creds.signedUrlSeconds });
    return ufsUrl;
  }
  const appId = appIdFromToken(creds.token);
  if (!appId) throw new Error("The UploadThing token does not carry an app id");
  return `https://${appId}.ufs.sh/f/${encodeURIComponent(key)}`;
}

/** Best effort: a file that cannot be deleted is left behind, not an error for the admin. */
export async function deleteFiles(keys) {
  const list = keys.filter((key) => typeof key === "string" && key !== "");
  if (list.length === 0) return;
  try {
    const api = await storageClient();
    if (api) await api.deleteFiles(list);
  } catch (error) {
    console.error("[uploads] delete failed:", error?.message ?? error);
  }
}

export async function storageReady() {
  return Boolean((await uploadthingCredentials()).token);
}

export async function testStorage() {
  const api = await storageClient();
  if (!api) throw new Error("No token saved");
  const usage = await api.getUsageInfo();
  return { totalBytes: usage?.totalBytes ?? null, filesUploaded: usage?.filesUploaded ?? null, limitBytes: usage?.limitBytes ?? null };
}
