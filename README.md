# PoE2 build planner

A local passive tree planner for Path of Exile 2. Needs [Node.js](https://nodejs.org) 22 or newer and Git. There is nothing to install.

Download GGG's official tree data once:

```bash
git clone --depth 1 --branch 1.0.0 https://github.com/grindinggear/poe2-skilltree-export.git poe2-planner/tree
```

Start the planner, then open http://localhost:4870:

```bash
node poe2-planner/server.mjs
```

Each tree is saved in `poe2-planner/builds/<profile>/<tree>.json`. The same files can be read and edited from the command line; run `node poe2-planner/cli.mjs` for usage. Run the tests with `node poe2-planner/test.mjs`.

Stat totals cover the passive tree only. There is no gear, gem or DPS calculation.

Not affiliated with or endorsed by Grinding Gear Games. Tree data and art belong to them.
