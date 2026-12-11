// My Profile → Countries & portals: the country cards. Draws exactly the markup of profileCountryCardsHtml() in
// js/app/08-portals-countries.js, which still works out the cards and wires their clicks after each draw.

type Card = { name: string; isDefault: boolean; on: boolean; portals: string; flag: { src: string; alt: string } | null };

const s = (v: unknown) => (v == null ? "" : String(v));
const FLAG = { verticalAlign: "middle", marginRight: "6px", borderRadius: "2px", boxShadow: "0 0 1px rgba(0,0,0,0.3)",
  display: "inline-block", objectFit: "cover" } as const;

export function ProfileCountries({ cards }: { cards: Card[] }) {
  return (
    <>
      {(cards || []).map((c, i) => (
        <div key={i} className={`profile-country-card ${c.on ? "active" : ""}`} data-country={s(c.name)}>
          <div className="profile-country-card__left">
            <div className="profile-country-card__flag">
              {c.flag ? <img src={s(c.flag.src)} width="20" height="12" alt={s(c.flag.alt)} style={FLAG} /> : "🌐"}
            </div>
            <div className="profile-country-card__info">
              <div className="profile-country-card__name-row">
                <span className="profile-country-card__name">{s(c.name)}</span>
                {c.isDefault
                  ? <span className="profile-country-card__tag">Default</span>
                  : <span className="profile-country-card__tag profile-country-card__tag--beta">Beta</span>}
              </div>
              <span className="profile-country-card__portals" title={s(c.portals)}>{s(c.portals)}</span>
            </div>
          </div>
          <div className="profile-country-card__toggle">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
        </div>
      ))}
    </>
  );
}
