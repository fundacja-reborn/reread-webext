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

## What this does not protect against

- The server sees how many files there are, how big each one is, and when it was written.
- The server can give back an older version of a file, or nothing.
- Anybody who has the code can read everything that was sealed with it.
