const EXTENSION_BY_MIMETYPE: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/tiff": "tiff",
  "image/webp": "webp",
  "message/rfc822": "eml",
  "application/vnd.ms-outlook": "msg",
};

export function extensionForMimetype(mimetype: string): string {
  return EXTENSION_BY_MIMETYPE[mimetype] ?? "bin";
}

const UNSAFE_FILENAME_CHARS = /[/\\:*?"<>|\x00-\x1f]/g;

export function sanitizeFilename(name: string): string {
  return name.replace(UNSAFE_FILENAME_CHARS, "_").trim() || "download";
}

// Header values are limited to Latin-1, and Node throws on anything beyond
// it: a title containing a euro sign or a curly quote would turn the download
// into a 500. The plain filename is therefore reduced to ASCII, and
// filename* carries the real one for every client that understands it.
export function attachmentDisposition(title: string, mimetype: string): string {
  const filename = `${sanitizeFilename(title)}.${extensionForMimetype(mimetype)}`;
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_");
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
