import type { Building } from '../../../domain/types';
import type { JsonValidator } from '../../../data/validatedJson';
declare const validate: JsonValidator<Omit<Building, 'dlc' | 'type'>[]>;
export { validate };
export default validate;
