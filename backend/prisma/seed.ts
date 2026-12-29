import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { keyBetween } from '../src/common/fractional-index';

// Demo data for local development: two users sharing one board with a few cards.
// The password comes from SEED_PASSWORD so no credential is committed to the repo.
const prisma = new PrismaClient();

async function main() {
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 8) throw new Error('Set SEED_PASSWORD (at least 8 characters) in .env first');
  const hash = await argon2.hash(password);

  const ana = await prisma.user.upsert({ where: { email: 'ana@syncboard.dev' }, update: {}, create: { email: 'ana@syncboard.dev', name: 'Ana', passwordHash: hash } });
  const bob = await prisma.user.upsert({ where: { email: 'bob@syncboard.dev' }, update: {}, create: { email: 'bob@syncboard.dev', name: 'Bob', passwordHash: hash } });

  if (await prisma.board.findFirst({ where: { title: 'Launch plan', members: { some: { userId: ana.id } } } })) {
    console.log('Seed data already exists');
    return;
  }

  let colPos: string | null = null;
  const titles = ['To do', 'Doing', 'Done'];
  const board = await prisma.board.create({
    data: {
      title: 'Launch plan',
      members: { create: [{ userId: ana.id, role: 'OWNER' }, { userId: bob.id, role: 'EDITOR' }] },
      columns: { create: titles.map((title) => ({ title, position: (colPos = keyBetween(colPos, null)) })) },
    },
    include: { columns: true },
  });
  const byTitle = Object.fromEntries(board.columns.map((c) => [c.title, c.id]));
  const cards: [string, string][] = [
    ['To do', 'Write the landing page copy'], ['To do', 'Set up error tracking'],
    ['Doing', 'Design the pricing table'], ['Done', 'Register the domain'],
  ];
  const last: Record<string, string | null> = {};
  for (const [col, title] of cards) {
    const position = (last[col] = keyBetween(last[col] ?? null, null));
    await prisma.card.create({ data: { boardId: board.id, columnId: byTitle[col], title, position, createdById: ana.id } });
  }
  console.log('Seeded: ana@syncboard.dev and bob@syncboard.dev (password = SEED_PASSWORD), board "Launch plan"');
}

main().finally(() => prisma.$disconnect());
