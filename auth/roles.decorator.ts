/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SetMetadata } from '@nestjs/common';
import { BackendUserRole } from '../database/user.schema.ts';

export const ROLES_KEY = 'notiq_roles';
export const Roles = (...roles: BackendUserRole[]) => SetMetadata(ROLES_KEY, roles);
