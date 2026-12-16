// Usage: node deploy/snapshot.ts <lezer.sqlite> <doel.sqlite>   (from deploy/backup.sh)
import { snapshot } from '../src/lib/server/backup.ts';

const [bron, doel] = process.argv.slice(2);
if (!bron || !doel) {
  console.error('gebruik: node deploy/snapshot.ts <lezer.sqlite> <doel.sqlite>');
  process.exit(2);
}
snapshot(bron, doel);
