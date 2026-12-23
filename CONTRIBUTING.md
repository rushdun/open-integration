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

### Generic models

- Generic shapes only. No real makes, models, badges, logos or recognisable designs.
- Models are `drive-vehicle` JSON (version 1): primitives (`box`, `taper`, `wheel`) in metres, origin on the ground at the body centre, x right, y up, forward is -z.
- Edit `tools/build-vehicles.mjs` or `tools/build-aircraft.mjs` and run it (`node tools/build-vehicles.mjs`, `node tools/build-aircraft.mjs`); do not hand-edit the generated JSON.
- Run `node --test tests/*.test.mjs` and `node tools/trace.mjs .` before opening a pull request.

### Real vehicle models

Rushdun loads models of real vehicles only from this repository, so a real vehicle model is contributed here first. The rules are in [docs/real-vehicle-models.md](docs/real-vehicle-models.md): glTF 2.0 source and levels of detail in metres, x right, y up, forward -z, origin on the ground under the middle of the axles; named wheels, doors, lids, lights, mirrors and steering wheel with pivots on their axes; a `paint` material; triangle and texture budgets per road-user kind; collision hulls; metadata (make, model, year, body type, stated dimensions, licence, provenance, contributor); badges, logos, wordmarks and number plates removed.

- One model per pull request, in `vehicles/models/<make>-<model>-<year>/`.
- Commit subject `vehicle(<id>): add model`, with `Signed-off-by` on every commit.
- Pull request with the [vehicle-model template](.github/PULL_REQUEST_TEMPLATE/vehicle-model.md) (add `?expand=1&template=vehicle-model.md` to the compare page address), title `vehicle(<make>-<model>-<year>): add <body type>`. The `vehicle-model-pr` check ([workflow](.github/workflows/vehicle-model-pr.yml), [script](tools/pr/check-vehicle-pr.mjs)) checks the title, the template fields, the commits, the folder, the metadata and runs `tools/fbx-to-glb/check.mjs` on the model.
- To propose a model first, open an issue with the [Real vehicle model form](.github/ISSUE_TEMPLATE/vehicle-model.yml).

In short (the [disclaimers](docs/real-vehicle-models.md#disclaimers) give the full text; not legal advice): you must own the model or hold rights that allow its distribution under AGPL-3.0-or-later and the contributor licence agreement below (or, for a model by someone else, its CC0 1.0 or CC BY licence); trademarks, names and trade dress belong to their owners and are used only to identify the vehicle; including a model does not mean the vehicle's maker endorses, sponsors or is affiliated with Rushdun; models are provided without warranty under their licence; the [Rushdun terms of use](https://rushdun.github.io/terms.html) apply to the website and app outputs and add no restriction to the AGPL.

## Contributor licence agreement

To keep these assets usable everywhere Rushdun uses them, including in software that is not open source, each contribution comes with this agreement:

1. You keep the copyright in your contribution.
2. You grant Abdul, Hashim a perpetual, worldwide, irrevocable, royalty-free right to use, copy, modify, relicense and distribute your contribution, alone or as part of other works, including proprietary ones.
3. You confirm the contribution is your own work, or that you have the right to give it under these terms, and that it does not copy anyone else's design or trademark, apart from a real vehicle's design, name and markings in a real vehicle model as [docs/real-vehicle-models.md](docs/real-vehicle-models.md) allows.
4. Your contribution is also available to everyone under AGPL-3.0-or-later, like the rest of this repository.

You accept the agreement by adding this line to each commit (`git commit -s` adds it):

```
Signed-off-by: Your Name <your@email>
```

or by commenting on your first pull request: "I accept the contributor licence agreement in CONTRIBUTING.md."

This summary is not legal advice.

## Author's wishes

Using the Rushdun website and its content, including images and recordings made with the Rushdun apps, to train machine-learning or AI models is not permitted under the [Rushdun terms of use](https://rushdun.github.io/terms.html). The asset files themselves are licensed under AGPL-3.0-or-later, and those terms add no restriction to that licence.
