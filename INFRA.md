# Ficha de Infraestrutura — Wurm Online Historical Archive

- **Papel no Ecossistema:** Arquivo histórico imutável de logs e eventos do Wurm Online (listado no Wurm Nodle)
- **URL em Produção:** https://wurm-online-historical-archive.pages.dev (Cloudflare Pages)
- **Repositório GitHub:** https://github.com/Jotasiete7/Wurm-Online-Historical-Archive
- **Catálogo Mestre Local:** `D:\Projetos\CATALOGO_GERAL.md`

## Banco de Dados (Supabase)
- **Usa Supabase?** Sim — monitorado pelo `Supabase-KeepAlive-Wurm` via RPC `ping_keepalive()` (escrita leve em `keepalive_heartbeat`)
- **Nome do Projeto no Painel:** `Wurm Online Historical Archive` (`us-east-2`)
- **Project ID (`SUPABASE_PROJECT_REF`):** `grkqxztxxelebdflhnlv`
- **Endpoint API:** `https://grkqxztxxelebdflhnlv.supabase.co`
- **Conta / Organização Dona:** `jaimeengelmann@gmail.com` (Org: `jotasiete` — Vaga 2/2)
- **Link Direto do Painel:** https://supabase.com/dashboard/project/grkqxztxxelebdflhnlv

### Tabelas e RPCs Usadas por este Projeto
- **Tabelas:** `raw_logs`, `keepalive_heartbeat`
- **RPC:** `ping_keepalive()`
- **Storage Bucket:** `logs-archive` (público para leitura, limite 50 MB por arquivo, `text/plain` apenas)

### Nota sobre Tabelas Legadas no Mesmo Banco
O schema `public` deste projeto ainda contém 9 tabelas legadas do **Jackal-Atlas** (`app_settings`, `influence_ranges`, `map_config`, `milestones`, `objectives`, `point_events`, `points`, `profiles`, `routes`) referentes ao período anterior à migração do Jackal-Atlas para o plano Pro (`ndeepjongrkeldzrssis`) em 17/10/2026. Elas não são utilizadas pelo Historical Archive e são mantidas intactas como histórico.
