import { MovieParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createSoap2day } from './create-soap2day';

export const Soap2day = providerClass(MovieParser, createSoap2day);
export type Soap2day = InstanceType<typeof Soap2day>;
