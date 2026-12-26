import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDocumentProxy } from "unpdf";

const QPDF_TIMEOUT_MS = 30_000;

// qpdf leaves compressed streams as they are, so the result is about the size
// of the input. The headroom only exists to stop a crafted file from filling
// the memory of the process.
const MAX_GROWTH_FACTOR = 3;
const MAX_GROWTH_BYTES = 10 * 1024 * 1024;

export class WrongPdfPasswordError extends Error {
  constructor() {
    super("Wrong password");
  }
}

/// Whether a PDF needs a password just to be opened.
///
/// Deliberately not the same as "is encrypted": a PDF that merely forbids
/// printing or copying is encrypted too, but with an empty password, and
/// every reader opens it without asking. Those are ordinary documents here.
export async function isPasswordProtectedPdf(buffer: Buffer, mimetype: string): Promise<boolean> {
  // The reference to the encryption settings is never itself encrypted or
  // compressed, so its absence settles the question without parsing.
  if (mimetype !== "application/pdf" || !buffer.includes("/Encrypt")) return false;
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    await pdf.loadingTask.destroy();
    return false;
  } catch (err) {
    // Anything else means the file is damaged, and a password will not help.
    return err instanceof Error && err.name === "PasswordException";
  }
}

/// Returns the PDF without its encryption.
///
/// The result only ever exists in memory. The password reaches qpdf through
/// stdin rather than as an argument, where every process on the host could
/// read it, and the one file written to disk is the still encrypted original.
///
/// qpdf rather than the pdf.js build used for reading text: pdf.js can open a
/// protected file but not write an unprotected one, and the AI providers need
/// the actual PDF to be able to read a scan.
export async function decryptPdf(buffer: Buffer, password: string): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), "belegeai-pdf-"));
  try {
    const input = path.join(dir, "in.pdf");
    await writeFile(input, buffer, { mode: 0o600 });
    return await runQpdf(input, password, buffer.length * MAX_GROWTH_FACTOR + MAX_GROWTH_BYTES);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function runQpdf(input: string, password: string, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn("qpdf", ["--password-file=-", "--decrypt", input, "-"], { timeout: QPDF_TIMEOUT_MS });
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = "";

    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        child.kill("SIGKILL");
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 2000) stderr += chunk.toString();
    });
    child.on("error", (err) => reject(new Error(`qpdf could not be started: ${err.message}`)));
    child.on("close", (code) => {
      // 3 means "succeeded with warnings", common for slightly malformed
      // files that still open everywhere.
      if (code === 0 || code === 3) resolve(Buffer.concat(chunks));
      else if (/invalid password/i.test(stderr)) reject(new WrongPdfPasswordError());
      else reject(new Error(`qpdf failed (${code ?? "killed"})`));
    });

    // qpdf may exit before reading its input; without a listener the resulting
    // EPIPE would take the whole process down.
    child.stdin.on("error", () => {});
    child.stdin.end(`${password}\n`);
  });
}
