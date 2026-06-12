import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Markiert eine Route als oeffentlich (kein JWT erforderlich). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
