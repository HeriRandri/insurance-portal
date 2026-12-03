
import 'dotenv/config';
import { hash } from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});

const prisma = new PrismaClient({ adapter });

async function main() {
  const email = 'client@test.com';

  const client = await prisma.user.findUnique({
    where: { email },
  });

  if (!client || client.role !== 'CLIENT') {
    throw new Error(
      'Client introuvable ou le compte n’est pas un client.',
    );
  }

  const password = process.env.CLIENT_NEW_PASSWORD;

  if (!password || password.length < 12) {
    throw new Error(
      'Le nouveau mot de passe doit contenir au moins 12 caractères.',
    );
  }

  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error(
      'Le mot de passe ne doit pas dépasser 72 octets.',
    );
  }

  const passwordHash = await hash(password, 12);

  await prisma.user.update({
    where: { email: client.email },
    data: { passwordHash },
  });

  console.log(
    'Mot de passe CLIENT réinitialisé avec succès.',
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
