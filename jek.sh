
#!/bin/bash
set -e

bundle check >/dev/null 2>&1 || bundle install
bundle exec jekyll serve --livereload

