# Avaliação de Migração: SQLite para PostgreSQL

## Diagnóstico Atual
O Briefify utiliza `sqlite` (`file:./dev.db`) no `prisma/schema.prisma`.

### Por que SQLite não é adequado para produção SaaS
1. **Concorrência de escrita**: SQLite aplica lock em nível de arquivo durante escritas (`SQLITE_BUSY` sob carga simultânea de webhooks Stripe + criação de resumos + sessões).
2. **Arquitetura stateless / serverless**: Em plataformas como Vercel, containers/lambdas não compartilham filesystem persistente; `dev.db` local seria perdido a cada deploy ou escalonamento horizontal.
3. **Backup & Point-in-Time Recovery (PITR)**: Produção exige snapshots automáticos, replicação e PITR, recursos nativos em PostgreSQL gerenciado (Neon, Supabase, RDS, Prisma Postgres).

## Compatibilidade do Schema Atual
O schema em `prisma/schema.prisma` foi auditado e padronizado com:
- Tipos portáveis (`String`, `Int`, `Boolean`, `DateTime`) sem extensões específicas de SQLite.
- Índices explícitos para consultas frequentes (`@@index([userId, createdAt])` em `Summary`, `@@index([status])` em `Subscription`, `@@index([userId])` em `Account`/`Session`).
- Integridade referencial com `onDelete: Cascade` e unicidade em `StripeWebhookEvent.stripeEventId`.

## Plano de Migração Preservando Dados
1. **Backup prévio**: Execute `node scripts/export-sqlite-backup.mjs` (gera snapshot JSON em `backups/`, ignorado pelo Git) e copie `prisma/dev.db`.
2. **Provisionar PostgreSQL** e configurar `DATABASE_URL="postgresql://..."`.
3. **Atualizar `datasource db`** em `prisma/schema.prisma` para `provider = "postgresql"`.
4. **Criar migration inicial**: `npx prisma migrate dev --name init_postgres`.
5. **Migrar dados existentes** (ex.: via `pgloader` ou script Node/Prisma lendo do SQLite e inserindo no PostgreSQL em ordem topológica: `User` -> `Account` -> `Subscription` -> `Summary` -> `StripeWebhookEvent`).
6. **Validar contagens e integridade** antes de apontar o tráfego de produção.
