# Nexus

A lightweight, static personal intelligence dashboard with searchable conversation records, project tracking, and private GitHub archive access.

No personal data, exports, passwords, tokens, or data files belong in this repository.

## Hosting

Use GitHub Pages with the main branch and root folder. The frontend is plain HTML, CSS and JavaScript; no build command or server is needed.

## Privacy

The site shell is public. Access to private records relies on a fine-grained, read-only GitHub token restricted to the separate private data repository. Tokens are kept only in browser memory. The dashboard never embeds private data or credentials in the public source.

The archive assistant is a source retrieval tool, not a generative model. Keywords and suggested project candidates require review.
