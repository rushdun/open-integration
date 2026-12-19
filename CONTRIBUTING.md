# Contributing to Drive Assets

Thank you for helping. These are the open vehicle models and textures used by Rushdun. They are licensed under AGPL-3.0-or-later; see [LICENSE](LICENSE).

## Maintainer

Open and community-driven. Anyone willing to contribute is invited to step in: review pull requests, triage issues, or take on an area such as a vehicle class. Say so in an issue and start.

## Reviewer

Per pull request, by convention: the contributor with the most lines contributed to the files a pull request changes acts as the default reviewer. This puts review with whoever already has the most context. Find them with:

```sh
git blame --line-porcelain -- <file> | sed -n 's/^author //p' | sort | uniq -c | sort -rn
```

If that person is the author of the pull request, the contributor with the next most lines reviews.

## What makes a good model

- Generic shapes only. No real makes, models, badges, logos or recognisable designs.
- Models are `drive-vehicle` JSON (version 1): primitives (`box`, `taper`, `wheel`) in metres, origin on the ground at the body centre, x right, y up, forward is -z.
- Edit `tools/build-vehicles.mjs` and run `node tools/build-vehicles.mjs`; do not hand-edit the generated JSON.
- Run `node --test tests/*.test.mjs` and `node tools/trace.mjs .` before opening a pull request.

## Contributor licence agreement

To keep these assets usable everywhere Rushdun uses them, including in software that is not open source, each contribution comes with this agreement:

1. You keep the copyright in your contribution.
2. You grant Abdul, Hashim a perpetual, worldwide, irrevocable, royalty-free right to use, copy, modify, relicense and distribute your contribution, alone or as part of other works, including proprietary ones.
3. You confirm the contribution is your own work, or that you have the right to give it under these terms, and that it does not copy anyone else's design or trademark.
4. Your contribution is also available to everyone under AGPL-3.0-or-later, like the rest of this repository.

You accept the agreement by adding this line to each commit (`git commit -s` adds it):

```
Signed-off-by: Your Name <your@email>
```

or by commenting on your first pull request: "I accept the contributor licence agreement in CONTRIBUTING.md."

This summary is not legal advice.

## Author's wishes

Using the Rushdun website and its content, including images and recordings made with the Rushdun apps, to train machine-learning or AI models is not permitted under the [Rushdun terms of use](https://rushdun.github.io/terms.html). The asset files themselves are licensed under AGPL-3.0-or-later, and those terms add no restriction to that licence.
