import raw from '../../data/content/civ-formations.json';
import playbooksRaw from '../../data/content/civ-formation-playbooks.json';
import type { CivFormationContent, CivFormationPlaybook } from '../domain/civFormations';

// 由 content-civ-formations 与 content-civ-formation-playbooks schema 校验随构建提交的内容。
export const civFormationContent = raw as CivFormationContent[];
export const civFormationPlaybooks = playbooksRaw as CivFormationPlaybook[];
