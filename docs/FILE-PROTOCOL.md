# Shared file protocol — eevl-files/1

Status: foundation only. The module `assets/js/virtual-files.js` implements the in-memory file store and byte-exact Base64 bundle. An internal Script Studio adapter is implemented; AI Connection transport, direct binary and ZIP transports, and headless graphics rendering are later phases; current eevl-tools/1 requests remain unchanged.

## Contract

A bundle is `{"protocol":"eevl-files/1","files":[...]}`. Each record has filename (relative POSIX path), mime (media type without parameters), size (raw byte count), sha256 (64 lowercase hex characters), encoding ("base64"), and content (canonical padded RFC 4648 Base64). Empty files use empty content. Text uses UTF-8. MIME is descriptive, not a security guarantee. Arbitrary binary formats are accepted. SHA-256 checks integrity, not origin or authenticity.

Proposed integration: optional input/output file bundles alongside numerical results, without changing the existing tool identifier or required fields. Each execution has isolated virtual input/output stores; no implicit access to host disk or network. Transport adapters may later deliver binary or ZIP payloads using the same filename, MIME, size and digest metadata; do not claim these modes are implemented yet.

## API

- createVirtualFiles(options): independent in-memory store, write(path, bytesOrText, {mime,overwrite}), read(path), readText(path), has(path), remove(path), list(), count, totalBytes. Read and write copy bytes. Default overwrite false.
- encodeVirtualFiles(store): asynchronous JSON-compatible bundle, sorted paths, snapshot before hashing.
- decodeVirtualFiles(bundle,options): asynchronous validation and reconstruction; failure returns no partial store.
- validateFilePath, inferFileMime, bytesToBase64, base64ToBytes, sha256Bytes: reusable utilities.

Defaults: 64 files, 20 MiB per file, 40 MiB total raw bytes; callers may lower limits. Base64 adds about 33% plus metadata. Enforce request body limits before JSON parsing at adapter boundaries. No silent truncation. Paths are NFC, case-sensitive on lookup, with case-insensitive collision rejection, max 1024 UTF-16 code units, 24 components, 240 code units per component. Reject absolute paths, dot traversal, backslashes, control characters, Windows reserved device names, trailing dots and file/directory collisions. Materialization adapters must additionally check destination containment, symlinks, and platform restrictions. No implicit overwrite, execution or rendering of received content. SVG/HTML must be treated as untrusted data.

Browser secure contexts and Node >=22 supply Web Crypto, TextEncoder, atob and btoa. No new dependency, DOM, disk or network requirement. The existing project-directory module continues to manage physical directories; its legacy path behavior is unchanged. Integration should reuse the virtual store rather than inventing a parallel transport per app.

## Validation

`node --test tests/virtual-files.test.mjs` covers text, PNG fixture, SVG, all 256 byte values, empty files, SHA-256 known vector, malformed Base64, tampering, quotas, collision and copy isolation. Actual AI transfer and generated graphics are separate integration tests still pending.

Script Studio internal integration: see [SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md#sessão-virtual-de-arquivos-integração-interna). Public runner contracts are unchanged.
