## Summary

<!-- Describe what this pull request changes and why. -->

## Type of Change

- [ ] Bug fix
- [ ] New feature
- [ ] Documentation / OSS governance
- [ ] Refactor / Performance / Maintenance

## Verification

- [ ] `npm run check` passes locally
- [ ] `npm test` passes locally (`node --test test`)
- [ ] Added or updated tests covering the change

## Checklist

- [ ] No hardcoded API keys, tokens, personal URLs, emails, or `.sqlite` / `.env` files
- [ ] Multi-tenant isolation (`dbContext` / `finance-store` / `planner-store`) is preserved
- [ ] If files in `public/` changed, bumped `CACHE_NAME` in `public/sw.js` and query versions in `public/index.html`
