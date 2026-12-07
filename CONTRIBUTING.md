# Contribute to Astro

A measured fit report is as useful as a new feature. Start with the [parts list](hardware/PARTS.md) or explore the [application](software/README.md). Search existing issues before opening a new one.

## Report a fit issue

Include the part name, model revision, filament, layer height, slicer, measured dimensions and expected result. If possible, reproduce the issue with a fit gauge before printing a complete case. A cropped photo on a plain background works well. Remove location metadata and cover any serial numbers, labels and displays.

## Check a local build

Run `python3 tests/artifacts.py` at the project root, then `cd software && npm ci --ignore-scripts && npm test`. A [sample CI configuration](docs/ci-example.yml) runs the same checks.

To rebuild the standalone print download from the checked-in models, run `python3 tools/package_prints.py /tmp/astro-print-files.zip`. It includes the seven STLs, parts list, assembly and printing guides, image, license and editable enclosure CAD.

## Propose a change

1. Fork the project and make a branch for one change.
2. For hardware changes, edit the CAD source and regenerate the affected print files. Report the gauge result and distinguish a virtual fit from a physical fit.
3. For software changes, run the checks in the [software guide](software/README.md). Use an invented scenario to reproduce the behavior.
4. Describe what changed, how you tested it and any remaining limitations. Keep source notices for third-party work.

By submitting a contribution you confirm you may share it. You retain ownership. For the submitted contribution, you grant the public the permissions in [LICENSE](LICENSE) and grant Frontier App Labs a non-exclusive, worldwide, royalty-free, perpetual permission to use, modify, reproduce and distribute your contribution as part of Astro, including in products it makes and sells. We ask for this additional permission because Frontier sells assembled units. Do not submit work whose license does not allow the grant.

Never post credentials, private keys, personal recordings, real conversations, home entity names, account IDs, serial numbers or diagnostic bundles. See [Security and privacy](SECURITY.md) for private reporting.
