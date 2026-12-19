# Drive Assets requirements

### AST-01: Generated, indexed models
Every model listed in vehicles/index.json exists and equals the output of tools/build-vehicles.mjs. Method: T.

### AST-02: Valid, bounded geometry
Every model follows the drive-vehicle schema, uses known materials, has a paint part, and every shape stays within the model's stated dimensions. Method: T.

### AST-03: Generic designs
No model carries a real maker's name, badge, logo or recognisable design. Method: D.
