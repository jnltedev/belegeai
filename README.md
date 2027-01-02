# BelegeAI

A self-hosted document archive. Drop in receipts, invoices, contracts and
letters; an AI model reads each one, works out what kind of document it is,
fills in the fields, and files it. Afterwards you can search the archive in
plain language, or simply ask it questions.

Everything runs on your own machine. Documents live in your own object
storage, metadata in your own database. The only thing that ever leaves your
server is the text sent to the AI provider you configure. Point it at a local
model instead, or leave it unconfigured, and nothing leaves at all.

## What it does

**Reads documents for you.** Upload a PDF or a photo and the extraction step
returns a document type, the fields that type defines, suggested tags and the
full text. You confirm or correct it; the archive learns nothing behind your
back and every suggestion stays editable.

**Fetches documents on its own.** Point it at an IMAP mailbox and attachments
are imported as they arrive, including attachments nested inside forwarded
emails. Anything imported this way waits in an import queue for you to
confirm, rather than being filed unseen.

**Answers questions.** Ask "what did I pay Telekom in August" and the chat
searches the archive three ways at once - full text, fuzzy word matching and
semantic similarity - then answers from the documents it found, citing them.

**Stays yours.** Postgres, MinIO and two Node services. No accounts anywhere
else, no telemetry, no phoning home. The AI can run on your own hardware too:
point it at an Ollama server and no document text ever crosses your network
boundary.

## Requirements

- Docker and Docker Compose
- Roughly 2 GB of RAM
- For the AI features, either an API key for Google Gemini, OpenAI or
  Anthropic, or an [Ollama](https://ollama.com) server of your own. Both are
  optional; without either, the archive works as a manual filing cabinet.

## Getting started

```bash
git clone https://github.com/jnltedev/belegeai.git
cd belegeai
cp .env.example .env
```

Open `.env` and set at least these three:

```bash
SESSION_SECRET=$(openssl rand -hex 32)
SETTINGS_ENCRYPTION_KEY=$(openssl rand -hex 32)
INTERNAL_INGEST_SECRET=$(openssl rand -hex 32)
```

Then start it:

```bash
docker compose up -d
```

Open <http://localhost:3005> and register. **The first account becomes the
administrator, and registration closes permanently once it exists** - every
further account is created by invitation from the admin area. There is no
open sign-up to leave exposed by accident.

### Running from source instead of published images

`docker-compose.yml` pulls the published images. To build them from your
checkout instead:

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

## Configuration

Everything lives in `.env`; `.env.example` documents each value in place.
The ones worth knowing about:

| Variable | Meaning |
| --- | --- |
| `PUBLIC_APP_URL` | The address the app is reachable at. Used for links in outgoing email. |
| `COOKIE_SECURE` | Set to `true` once TLS terminates in front of the app. |
| `AI_PROVIDER` | `gemini`, `openai`, `anthropic` or `ollama`. |
| `AI_API_KEY` | Your provider's key. Leave empty to run the archive entirely manually. Not needed by `ollama`, which is switched on by `AI_BASE_URL` instead; set it there only if your server sits behind a proxy wanting a bearer token. |
| `AI_BASE_URL` | Address of your own Ollama server, e.g. `http://llm.example.lan:11434`. Read only when `AI_PROVIDER=ollama`. |
| `AI_MODEL` | Optional. Empty uses the provider's default. |
| `AI_EMBEDDING_MODEL` | Optional, powers semantic search. Empty uses the provider's default. |
| `DEFAULT_LANGUAGE` | `en` or `de`, for logged-out pages and new accounts. |
| `LOGO_FILENAME` | A file in `./branding/`, or a full `https://` URL. |
| `MAX_UPLOAD_MB` | Per-file upload limit. Defaults to 25. |

Only the frontend container is meant to be reachable from outside. It proxies
every `/api/*` request to the backend over the internal Docker network, so a
reverse proxy or tunnel only ever needs to know about that one port. Postgres,
MinIO and the backend bind to `127.0.0.1` regardless of the ports you set.

### AI providers

| Provider | Extraction | Chat | Semantic search |
| --- | --- | --- | --- |
| Google Gemini | yes | yes | yes |
| OpenAI | yes | yes | yes |
| Anthropic Claude | yes | yes | no |
| Ollama (local) | text PDFs and images | yes | yes |

Anthropic publishes no embedding endpoint, so with Claude the chat falls back
to full-text and fuzzy retrieval. Everything else behaves identically.

### Running the model yourself

Set `AI_PROVIDER=ollama` and point `AI_BASE_URL` at your own
[Ollama](https://ollama.com) server. Nothing then leaves your network. The
server belongs on its own machine, not in this compose stack: a model wants a
GPU or a lot of memory, the archive does not.

```bash
# on the Ollama machine
ollama pull qwen3-vl:8b
ollama pull nomic-embed-text
```

Those two are only the defaults. Any Ollama model works, chosen with
`AI_MODEL` and `AI_EMBEDDING_MODEL`, as long as it meets one condition each.

**The document model** has to follow a JSON schema, which Ollama enforces for
any model, though a small one keeps to it less reliably. Vision is only
needed if you upload photos; for PDFs a plain text model is enough.
`qwen3-vl`, `gemma4` and `minicpm-v` all read images, `glm-ocr` is built for
exactly this kind of page.

**The embedding model** has to output exactly 768 numbers, because that is
the width the archive stores. Two do:

| Model | Dimensions | Works |
| --- | --- | --- |
| `nomic-embed-text` | 768 | yes, the default |
| `embeddinggemma` | 768 | yes |
| `mxbai-embed-large` | 1024 | no |
| `bge-m3` | 1024 | no |
| `all-minilm` | 384 | no |

A model that returns the wrong width does not break anything: semantic search
switches itself off with a line in the log, and the chat answers from
full-text and fuzzy retrieval instead.

Two differences worth knowing before you switch:

**Ollama cannot read a PDF.** A PDF reaches the model as its embedded text
layer, so anything digitally produced (invoices, official letters, bank
statements) works normally. So do scans made with the BelegeAI iOS app: it
reads every page on the phone and writes the text into the PDF invisibly
before uploading. A scan from somewhere else, with no text layer of its own,
is filed for manual entry with no suggestion; uploading it as a photo instead
works, because an image goes to the model as an image.

**Uploads stop waiting.** A local model needs minutes per document, so the
file is filed into the review queue immediately and analysed in the
background rather than holding up the browser.

Ollama has no authentication of its own. Keep the server on a private
network, or put it behind a reverse proxy expecting a bearer token and set
that token as `AI_API_KEY`.

### Notifications

Telegram, Discord and SMTP are configured in the admin area, not in `.env`,
and each can be tested from there. SMTP is also what sends invitations and
password resets - but it is optional: with no mail server configured, the
admin area shows the one-time link directly so it can be passed on by hand.

## REST API

Scripts, accounting software or a chat assistant can upload, search, download
and confirm documents. Create a key in the admin area and pick what it may
do: "Upload", "Search and download", "Confirm", or several. Existing keys keep
exactly the permissions they have.

| Request | Permission | What it does |
| --- | --- | --- |
| `POST /api/v1/documents` | upload | File a document (multipart field `file`). It waits in the import queue, titled by sender, date and amount once they are recognized. `duplicateOf` names an existing document that looks the same. |
| `GET /api/v1/documents?q=...` | read | Search recognized text, title and sender. Also filters by `type`, `tag`, `sender`, `source`, `unread`, `addedFrom` and `addedTo`. Newest document date first, latest import first with `sort=added`, or best match first with `sort=relevance`. `status=pending` lists what still waits in the import queue, `status=all` both. `sha256` finds exactly one file by the digest of its content. |
| `GET /api/v1/documents/<id>` | read | Metadata plus the full recognized text. |
| `GET /api/v1/documents/<id>/file` | read | Download the original file. |
| `POST /api/v1/documents/read` | read | Mark documents as read for this key: `{"ids": [...]}`, or `{"all": true}` once to start with what is new from now on. `POST /api/v1/documents/unread` takes it back. |
| `POST /api/v1/documents/<id>/confirm` | confirm | Release a document from the import queue as it stands, with the suggested title and fields. |

```bash
curl -G https://belege.example.com/api/v1/documents \
  -H "Authorization: Bearer $BELEGEAI_KEY" \
  --data-urlencode "q=telekom rechnung"
```

Reading only covers confirmed documents unless `status` asks for the import
queue, and `reviewStatus` tells the two apart. The same parameter opens the
text and the file of a waiting document. Correcting or discarding one stays
in the app. To see before an upload whether a file is already there, ask for
its digest with `status=all`. `source` says whether a document was added by
hand (`manual`), came by mail (`imap`) or through the API (`api`), and filters
by it. A key with read access sees the whole archive, so treat it like a
password.

To work through what is new, ask for `unread=true` and mark each document as
read once you are done with it. Fetching alone marks nothing, so a client that
breaks off finds the document again. Every key has its own read state, which
changes nothing in the app or for other keys.

The full reference is in the admin area under API documentation.

## iOS app

A native iPhone client is **in planning and arriving soon** as an additional
feature: browse and search the archive, work through the import queue, chat,
and capture receipts with the phone's document scanner straight into the same
extraction pipeline.

### Push notifications

The app can notify you when a document arrives by IMAP or API import. Apple
only accepts push notifications signed with an APNs key, and issuing one
requires a paid Apple developer account - which no self-hosted instance
should have to obtain just to receive a notification.

BelegeAI therefore offers a free push relay, so this feature is available to
everyone without any additional setup. Your instance registers with the relay
once and forwards notification requests through it. **Notification text never
reaches the relay**: only an identifier and a message key are transmitted,
and the app resolves the wording locally.

The relay is not part of this repository and is not open source. If you would
rather not use it, run your own and point your instance at it with
`APNS_PUSH_PROXY_URL`; the protocol is a plain HTTP registration and send
endpoint. Push notifications are entirely optional and nothing else depends
on them.

## Development

```bash
cd backend  && npm install && npm run dev
cd frontend && npm install && npm run dev
```

The backend expects Postgres and MinIO to be reachable; the quickest way is
to start those two from the compose file and leave the rest stopped:

```bash
docker compose up -d postgres minio
```

Database migrations live in `backend/src/migrations` and run with
`npm run db:migrate`.

## Contributing

Issues and pull requests are welcome. Please open an issue before starting
anything substantial, so nobody spends an evening on something that turns out
not to fit. [CONTRIBUTING.md](CONTRIBUTING.md) covers the development setup
and what a change is expected to bring with it.

Found a security problem? Do not open an issue; see
[SECURITY.md](SECURITY.md).

## License

[GNU Affero General Public License v3.0](LICENSE). You may run, study, modify
and redistribute this software; if you offer a modified version to others over
a network, you have to make your changes available under the same license.
