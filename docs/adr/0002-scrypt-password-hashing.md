# 0002. Hash passwords with scrypt from node:crypto

## Status

Accepted

## Context

The API stores User passwords. Passwords must be stored only as secure, slow, salted hashes. The main candidates were:

- `scrypt` from the built-in `node:crypto` module. It needs no new dependency.
- `argon2id` through the `argon2` npm package. It is the current first choice of OWASP, but it adds a native dependency.
- `bcrypt` through an npm package. It adds a dependency and uses only the first 72 bytes of a password.

The algorithm is hard to change later: every stored hash depends on it, and a change needs a rehash on the next sign-in of each User.

## Decision

Use `scrypt` from `node:crypto` with the OWASP minimum parameters:

- `N = 2^17` (cost), `r = 8` (block size), `p = 1` (parallelization)
- a random salt of 16 bytes for each password
- a derived key of 64 bytes
- `maxmem = 256 MiB`

scrypt with these parameters needs about `128 * N * r = 128 MiB` of memory, plus a small overhead. The Node.js default `maxmem` is 32 MiB. On Node.js 24.21.0, `maxmem` set to exactly 128 MiB fails with `ERR_CRYPTO_INVALID_SCRYPT_PARAMS`, so `maxmem` is set to 256 MiB.

Use the asynchronous `crypto.scrypt`, so hashing runs in the libuv thread pool and does not block the event loop.

Store the parameters and the salt together with the hash, in one string:

```
scrypt$<N>$<r>$<p>$<salt base64>$<hash base64>
```

Compare hashes with `crypto.timingSafeEqual`.

## Consequences

- No new dependency is needed.
- One hash takes about 0.5 s and about 128 MiB of memory. With the default thread pool of 4 threads, four concurrent hash operations use about 512 MiB. This is the memory for hashing only, not an upper limit for the whole process.
- The stored parameters allow stronger parameters later. Old hashes stay verifiable with their own parameters.
- A switch to `argon2id` later needs a rehash on the next sign-in of each User, or a password reset.
