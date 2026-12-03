function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}
export const env = {
  get token() { return need('DISCORD_TOKEN'); },
  get guildId() { return need('GUILD_ID'); },
  dataDir: process.env.DATA_DIR ?? './data',
};
