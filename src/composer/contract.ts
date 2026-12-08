import { dataContract } from '@prisma/composer-prisma-cloud/orm';
import type { Contract } from '../prisma/contract';
import contractJson from '../prisma/contract.json';

export const catalogData = dataContract<Contract>(contractJson);
