import type { OpzoekmodelInstelling } from '../../lib/opzoekmodel.ts';
import type { VraagmodelInstelling } from '../../lib/vraagmodel.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch }) => {
  const lees = async <T>(pad: string): Promise<T | null> => {
    const res = await fetch(pad);
    return res.ok ? ((await res.json()) as T) : null;
  };
  const [vraagmodel, opzoekmodel] = await Promise.all([
    lees<VraagmodelInstelling>('/api/instellingen/vraagmodel'),
    lees<OpzoekmodelInstelling>('/api/instellingen/opzoekmodel'),
  ]);
  return { vraagmodel, opzoekmodel };
};
