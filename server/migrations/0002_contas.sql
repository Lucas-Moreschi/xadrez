-- Só acrescenta: o worker anterior continua funcionando com o banco já migrado.
-- Última vez que a sessão foi usada. As que já existem contam a partir de agora, para ninguém ser desconectado.
ALTER TABLE sessions ADD COLUMN seen INTEGER;
UPDATE sessions SET seen = CAST(unixepoch() AS INTEGER) * 1000;
-- De que rede veio a sessão (resumo do endereço): quem já entrou dali não é barrado por erros feitos de outros lugares.
ALTER TABLE sessions ADD COLUMN net TEXT;
CREATE INDEX sessions_user ON sessions (user_id);
-- Resumo do código de recuperação (NULL: a pessoa ainda não gerou um).
ALTER TABLE users ADD COLUMN recovery TEXT;
-- Espaço usado, em caracteres (é refeito quando passa do limite).
ALTER TABLE users ADD COLUMN used INTEGER NOT NULL DEFAULT 0;
