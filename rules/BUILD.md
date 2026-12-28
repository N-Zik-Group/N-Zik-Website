## Verification

- Install the test dependency in a virtual environment with `python -m pip install -r requirements-test.txt`.
- `python -B -m unittest discover -s tests -v`
- `node --test "tests/*.test.cjs"`
- Run these tests for website behavior, localization or test changes. For instruction-only changes, inspect the diff and run `git diff --check`; report the checks actually run and any remaining verification.
- For visual changes, serve the site with `python -m http.server 8000` and check desktop and mobile widths as described in `CONTRIBUTING.md`.
