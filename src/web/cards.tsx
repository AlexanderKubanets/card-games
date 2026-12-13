import { rankNames, suitInfo } from './game-copy'

type CardIdentity = { rank: string; suit: keyof typeof suitInfo }

function cardLabel({ rank, suit }: CardIdentity) {
  return `${Number.isNaN(Number(rank)) ? rankNames[rank] : rank}, ${suitInfo[suit].name}`
}

export function CardFace({ card, selected, onSelect }: {
  card: CardIdentity
  selected?: boolean
  onSelect?: () => void
}) {
  const { symbol, red } = suitInfo[card.suit]
  const className = `playing-card${red ? ' playing-card--red' : ''}`
  const face = <>
    <span className="card-index" aria-hidden="true">{card.rank}<span>{symbol}</span></span>
    <span className="card-pip" aria-hidden="true">{symbol}</span>
    <span className="card-index card-index--bottom" aria-hidden="true">{card.rank}<span>{symbol}</span></span>
  </>
  return onSelect
    ? <button type="button" className={className} aria-label={cardLabel(card)} aria-pressed={selected ?? false} onClick={onSelect}>{face}</button>
    : <span className={className} role="img" aria-label={cardLabel(card)}>{face}</span>
}

export function CardBack({ label, onSelect }: { label?: string; onSelect?: () => void }) {
  const back = <span className="card-back-pattern" aria-hidden="true">✦</span>
  return onSelect
    ? <button type="button" className="playing-card card-back" aria-label={label} onClick={onSelect}>{back}</button>
    : <span className="playing-card card-back" aria-hidden="true">{back}</span>
}
