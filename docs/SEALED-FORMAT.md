# The sealed file

This is the format of an encrypted file made by re/read. A file in this format can be read and written only with your code. `tools/decrypt.mjs` in this repository opens one without the extension; it is written from this description alone, and the project's tests open with it what the extension sealed.

All numbers are big-endian. HKDF is HKDF-SHA-256 (RFC 5869).

## The code

The key is 32 random bytes. The code is how the key is written down: 56 characters in groups of four, for example `0ABC-DEFG-...`.

- The alphabet is Crockford's base 32: `0123456789ABCDEFGHJKMNPQRSTVWXYZ`. When a code is read, letter case, spaces and hyphens do not matter, `O` is read as `0`, and `I` and `L` as `1`.
- Characters 1 to 52 hold 260 bits, five each, the most significant first: 4 bits of version (`0`), then the 256 bits of the key.
- Characters 53 to 56 are the checksum: the first 20 bits of SHA-256 over the ASCII text `reread/code/1`, one byte with the version, and the 32 bytes of the key.

## Derived keys

The key itself encrypts nothing. Two keys of 32 bytes are derived from it with HKDF, with a salt of 32 zero bytes:

| Key | HKDF info (ASCII) | Use |
|---|---|---|
| sealing key | `reread/sealing/1` | the keys of single files are derived from it |
| naming key | `reread/naming/1` | HMAC-SHA-256, for the names of files |

## The header

| Bytes | What |
|---|---|
| 0-7 | ASCII `RRSEALED` |
| 8 | version, `1` |
| 9 | size of a piece as a power of two, from `12` to `24`; re/read writes `20` (1,048,576 bytes) |
| 10-11 | length of the name in bytes |
| 12-43 | salt, 32 random bytes, new for every file |
| 44- | the name, UTF-8 |

The header is not encrypted. The name is the one the file was stored under; re/read never puts a title or an address there.

## The content

The key of the file is derived from the sealing key with HKDF: the salt from the header, the info `reread/file/1` (ASCII), 32 bytes.

The content is cut into pieces of the size the header says; the last one may be shorter, and an empty content is one empty piece. Each piece is encrypted with AES-256-GCM and followed by its 16-byte tag.

- Nonce, 12 bytes: seven zero bytes, the number of the piece in four bytes, counted from zero, and one byte that is `1` for the last piece and `0` for any other.
- Additional data: the whole header.

A file opens only when every piece does. Whoever opens it should also compare the name in the header with the name they asked for: the encryption shows that the file is one of yours, and the name shows that it is the one you wanted.

## The folder of a copy

The copy in your cloud is a folder named `reread-copy`. Every file in it is sealed as described above, and its name in the header is its name in the folder.

| File | What it holds |
|---|---|
| `code-check` | nothing: an empty content. The first device writes it when it connects, and until a state is there another device tries your code on it |
| `state-<device>` | what one device knows: a ZIP archive. `<device>` is a random number of 32 hexadecimal digits |
| `content-<name>` | the text or the pictures of one document, or the first part of them |
| `content-<name>-<n>` | the next parts, from `1`, when they do not fit in one file of 32 MiB |

`<name>` is HMAC-SHA-256 with the naming key, 64 hexadecimal digits. The same document has the same name on each of your devices.

**A state** is a backup of everything without the texts and the pictures, with the same files in it as the `.zip` that **Export** writes: `manifest.json`, `vocabulary.json`, `highlights.json`, `progress.json`, `removed.json`. One file is its own, `documents.json`: every article and book with its address or its author, its title (and the original one, if it was changed), the name of its site, its language, length, table of contents, tags and dates, its reading position, and the names of the `content-` files that hold its text and its pictures.

**A content** begins with two bytes: the number of its parts. What follows, joined with the further parts in order, is a ZIP archive:

| Content | Files in the archive |
|---|---|
| an article's text | `article.json` |
| a book's text | `book.json` |
| the pictures of either | `pictures.json` and the pictures it names |

Each of these `.json` files, and `documents.json`, has a `version`, now `1`. It is the version of the file's layout and not of re/read, and it goes up only when an older re/read would misread the new one. A re/read that finds a higher number than it knows, here or in the header of a file, leaves the document out and asks for an update.

Some programs that open ZIP archives warn about the two extra bytes at the beginning and open the archive anyway. If yours does not, remove the first two bytes.

The state is written before the contents it names, so a name in a state is not yet a promise that the file is there. The first part of a content is written last: when it is there, the content is whole.

A device that downloads reads the states of the others and never its own. It fetches a content only for a document it does not have, and leaves out a document whose contents are not all there or do not open. One thing it changes in the folder: it deletes the parts of a content that is damaged - cut short, changed, another file under that name, or without one of its further parts - so that a device that has the document writes them again. It never deletes a state, a file that a later version of re/read wrote, or a file that did not arrive as long as the server's list says it is.

## What this does not protect against

- The server sees how many files there are, how big each one is, and when it was written; and from the `state-` files, how many devices write there.
- The server can give back an older version of a file, or nothing.
- Anybody who has the code can read everything that was sealed with it.
