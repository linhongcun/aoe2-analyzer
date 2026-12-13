import { decodeProduction } from '../../../src/domain/production';

process.stdout.write(JSON.stringify(decodeProduction(process.argv[2] ?? '')));
