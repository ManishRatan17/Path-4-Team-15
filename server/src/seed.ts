import { migrate } from './config/migrate.js';
import { seedInventory } from './modules/inventory/inventory.seed.js';
import mongoose from 'mongoose';
import { randomBytes } from 'crypto';
import bcrypt from 'bcrypt';
import { connectDatabase } from './config/db.js';
import { User } from './modules/auth/auth.model.js';
async function seed() {
  await connectDatabase();
  await migrate();
  await seedInventory();
  if (process.argv.includes('--inventory-only')) return;
  for (const [role, name, alias] of [
    ['admin', 'Ananya Rao', 'admin'],
    ['customer', 'Cedar Press', 'customer'],
    ['delivery', 'Ravi Kumar', 'delivery'],
    ['delivery', 'Meera Shah', 'meera'],
    ['customer', 'Ink Works', 'ink'],
  ]) {
    const email = alias + '@dunder.test';
    if (await User.exists({ email })) continue;
    const password = randomBytes(12).toString('base64url');
    await User.create({
      role,
      name,
      email,
      password: await bcrypt.hash(password, 12),
    });
    console.log(email, password);
  }
}
seed().finally(() => mongoose.disconnect());
