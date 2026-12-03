import { dict, type Lang } from '@/lib/i18n';
import type { ItemLine } from '@/lib/trip-view';

/** Truck stock table (SPEC-v2 §5): Item · Loaded · Given · Expired · Left, with a total row. */
export function StockTable({ lang, items }: { lang: Lang; items: ItemLine[] }) {
  const t = dict(lang);
  const sum = (k: 'loaded' | 'given' | 'back' | 'left') => items.reduce((a, i) => a + i[k], 0);
  const name = (i: ItemLine) => (lang === 'ta' && i.nameTa ? i.nameTa : i.nameEn);
  return (
    <table className="stbl">
      <thead>
        <tr>
          <th>{t.item}</th><th className="n">{t.loaded}</th><th className="n">{t.given}</th>
          <th className="n">{t.expired}</th><th className="n">{t.leftS}</th>
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <tr key={i.id}>
            <td>{name(i)}</td><td className="n">{i.loaded}</td><td className="n">{i.given}</td>
            <td className="n">{i.back}</td><td className="n lft">{i.left}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>{t.total}</td><td className="n">{sum('loaded')}</td><td className="n">{sum('given')}</td>
          <td className="n">{sum('back')}</td><td className="n lft">{sum('left')}</td>
        </tr>
      </tfoot>
    </table>
  );
}
