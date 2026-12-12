import {
  createServerUploadForm,
  getDirectUploadEndpoint,
  MAX_UPLOAD_IMAGE_SIZE,
} from "@/functions/upload/uploadProvider";
import type { UploadServiceId } from "@/functions/upload/uploadSettings";
import { BodyTooLargeError, readLimitedBody } from "../functions/common/readLimitedBody.ts";
import { isSameOriginRequest } from "../functions/common/sameOriginRequest.ts";

const SERVER_UPLOAD_SERVICE: UploadServiceId = "gyazo";
const MAX_MULTIPART_OVERHEAD = 1024 * 1024;
const MAX_UPLOAD_RESPONSE_SIZE = 256 * 1024;
const MAX_DELETE_FORM_SIZE = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 60_000;
const SAFE_RESPONSE_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
} as const;

/** クエリ文字列が認証必須のGyazo中継だけを指定しているか確認する。 */
function getServiceId(request: Request) {
  const service = new URL(request.url).searchParams.get("service") as UploadServiceId | null;
  return service === SERVER_UPLOAD_SERVICE ? service : null;
}

/** Content-Lengthを必須にして、multipart解析前に過大要求を拒否する。 */
function validateContentLength(request: Request, maxSize: number) {
  const rawValue = request.headers.get("content-length");
  if (!rawValue || !/^\d+$/u.test(rawValue)) return new Response("Content-Length is required", { status: 411 });
  const contentLength = Number(rawValue);
  if (!Number.isSafeInteger(contentLength) || contentLength <= 0) {
    return new Response("Invalid Content-Length", { status: 400 });
  }
  return contentLength > maxSize ? new Response("Request body too large", { status: 413 }) : null;
}

/** Webから受け取った認証済みGyazo画像だけを固定APIへ中継する。 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return new Response("Cross-origin upload is not allowed", { status: 403 });
  }

  const serviceId = getServiceId(request);
  if (!serviceId) return new Response("Invalid upload service", { status: 400 });
  const lengthError = validateContentLength(request, MAX_UPLOAD_IMAGE_SIZE + MAX_MULTIPART_OVERHEAD);
  if (lengthError) return lengthError;

  let incoming: { get: (name: string) => string | Blob | null };
  try {
    const body = await readLimitedBody(request, MAX_UPLOAD_IMAGE_SIZE + MAX_MULTIPART_OVERHEAD);
    incoming = (await new Response(body, { headers: request.headers }).formData()) as unknown as typeof incoming;
  } catch (error) {
    if (error instanceof BodyTooLargeError) return new Response("Request body too large", { status: 413 });
    return new Response("Invalid upload form", { status: 400 });
  }

  const file = incoming.get("file");
  const credentialValue = incoming.get("credential");
  const credential = typeof credentialValue === "string" ? credentialValue.trim() : "";
  if (!(file instanceof Blob) || file.size === 0) return new Response("Image is required", { status: 400 });
  if (file.size > MAX_UPLOAD_IMAGE_SIZE) return new Response("Image too large", { status: 413 });
  if (!file.type.toLowerCase().startsWith("image/")) return new Response("Only images are allowed", { status: 415 });
  if (!credential) return new Response("Credential is required", { status: 400 });
  if (credential.length > 4096) return new Response("Credential is too long", { status: 400 });

  try {
    const fileName = "name" in file && typeof file.name === "string" ? file.name : `image-${Date.now()}`;
    const upstream = await fetch(getDirectUploadEndpoint(serviceId, credential), {
      method: "POST",
      redirect: "error",
      body: createServerUploadForm(serviceId, file, fileName, credential),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const headers = new Headers({ ...SAFE_RESPONSE_HEADERS, "Content-Type": "application/json; charset=UTF-8" });
    return new Response(await readLimitedBody(upstream, MAX_UPLOAD_RESPONSE_SIZE), {
      status: upstream.status,
      headers,
    });
  } catch {
    return new Response("Upload service unavailable", { status: 502 });
  }
}

/** Webから受け取ったGyazo画像削除を、固定APIへ認証情報付きで中継する。 */
export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return new Response("Cross-origin upload deletion is not allowed", { status: 403 });
  }
  if (getServiceId(request) !== "gyazo") return new Response("Unsupported deletion service", { status: 400 });
  const lengthError = validateContentLength(request, MAX_DELETE_FORM_SIZE);
  if (lengthError) return lengthError;

  let incoming: { get: (name: string) => string | Blob | null };
  try {
    const body = await readLimitedBody(request, MAX_DELETE_FORM_SIZE);
    incoming = (await new Response(body, { headers: request.headers }).formData()) as unknown as typeof incoming;
  } catch (error) {
    if (error instanceof BodyTooLargeError) return new Response("Request body too large", { status: 413 });
    return new Response("Invalid deletion form", { status: 400 });
  }
  const credentialValue = incoming.get("credential");
  const imageIdValue = incoming.get("imageId");
  const credential = typeof credentialValue === "string" ? credentialValue.trim() : "";
  const imageId = typeof imageIdValue === "string" ? imageIdValue.trim() : "";
  if (!credential || credential.length > 4096) return new Response("Invalid credential", { status: 400 });
  if (!/^[a-zA-Z0-9_-]{6,128}$/.test(imageId)) return new Response("Invalid image ID", { status: 400 });

  try {
    const upstream = await fetch(`https://api.gyazo.com/api/images/${encodeURIComponent(imageId)}`, {
      method: "DELETE",
      redirect: "error",
      headers: { Authorization: `Bearer ${credential}` },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    return new Response(null, { status: upstream.status, headers: SAFE_RESPONSE_HEADERS });
  } catch {
    return new Response("Upload deletion service unavailable", { status: 502 });
  }
}
