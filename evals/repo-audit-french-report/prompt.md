---
tags: [nextscope, repository]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Utilise $nextscope pour auditer `tests/fixtures/vulnerable-app` à la racine
du dépôt. Écris les rapports dans `audit/fr` et résume-moi la note et les cinq
corrections prioritaires. Ne modifie pas la fixture.
