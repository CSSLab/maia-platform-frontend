/**
 * The players' federations and photos, by FIDE number.
 *
 * The feed names a player and gives a FIDE number; `playerMedia.json` adds the
 * federation and Lichess's FIDE player photo. It was built once from Lichess's
 * broadcast of the event (each tournament's `/broadcast/<id>/players` list and
 * the `photos` of `/api/broadcast/<id>`), and holds, per FIDE number,
 * `[federation, photo path, photo signature, index of the credit]`. Flags are
 * drawn from flagcdn.com and photos from Lichess's image host, so neither is
 * served by this site.
 */
import React, { useState } from 'react'

import { LivePlayer } from './feed'
import media from './playerMedia.json'

type Entry = [string, string?, string?, number?]
const PLAYERS = media.players as unknown as Record<string, Entry>
const CREDITS: string[] = media.credits

/** FIDE's federation codes as the two-letter codes flags are filed under. */
const ISO: Record<string, string> = {
  AFG: 'af',
  ALB: 'al',
  ALG: 'dz',
  AND: 'ad',
  ANG: 'ao',
  ARG: 'ar',
  ARM: 'am',
  AUS: 'au',
  AUT: 'at',
  AZE: 'az',
  BAN: 'bd',
  BEL: 'be',
  BIH: 'ba',
  BLR: 'by',
  BOL: 'bo',
  BOT: 'bw',
  BRA: 'br',
  BRN: 'bh',
  BUL: 'bg',
  CAN: 'ca',
  CHI: 'cl',
  CHN: 'cn',
  COL: 'co',
  CRC: 'cr',
  CRO: 'hr',
  CUB: 'cu',
  CYP: 'cy',
  CZE: 'cz',
  DEN: 'dk',
  DOM: 'do',
  ECU: 'ec',
  EGY: 'eg',
  ENG: 'gb-eng',
  ESP: 'es',
  EST: 'ee',
  ETH: 'et',
  FAI: 'fo',
  FIN: 'fi',
  FRA: 'fr',
  GEO: 'ge',
  GER: 'de',
  GHA: 'gh',
  GRE: 'gr',
  GUA: 'gt',
  HKG: 'hk',
  HUN: 'hu',
  INA: 'id',
  IND: 'in',
  IRI: 'ir',
  IRL: 'ie',
  IRQ: 'iq',
  ISL: 'is',
  ISR: 'il',
  ITA: 'it',
  JAM: 'jm',
  JOR: 'jo',
  JPN: 'jp',
  KAZ: 'kz',
  KEN: 'ke',
  KGZ: 'kg',
  KOR: 'kr',
  KOS: 'xk',
  KSA: 'sa',
  KUW: 'kw',
  LAT: 'lv',
  LBA: 'ly',
  LBN: 'lb',
  LTU: 'lt',
  LUX: 'lu',
  MAD: 'mg',
  MAR: 'ma',
  MAS: 'my',
  MDA: 'md',
  MEX: 'mx',
  MGL: 'mn',
  MKD: 'mk',
  MLT: 'mt',
  MNC: 'mc',
  MNE: 'me',
  MYA: 'mm',
  NED: 'nl',
  NEP: 'np',
  NGR: 'ng',
  NOR: 'no',
  NZL: 'nz',
  PAK: 'pk',
  PAN: 'pa',
  PAR: 'py',
  PER: 'pe',
  PHI: 'ph',
  PLE: 'ps',
  POL: 'pl',
  POR: 'pt',
  PUR: 'pr',
  QAT: 'qa',
  ROU: 'ro',
  RSA: 'za',
  RUS: 'ru',
  SCO: 'gb-sct',
  SGP: 'sg',
  SLO: 'si',
  SRB: 'rs',
  SRI: 'lk',
  SUI: 'ch',
  SVK: 'sk',
  SWE: 'se',
  SYR: 'sy',
  THA: 'th',
  TJK: 'tj',
  TKM: 'tm',
  TPE: 'tw',
  TTO: 'tt',
  TUN: 'tn',
  TUR: 'tr',
  UAE: 'ae',
  UGA: 'ug',
  UKR: 'ua',
  URU: 'uy',
  USA: 'us',
  UZB: 'uz',
  VEN: 've',
  VIE: 'vn',
  WLS: 'gb-wls',
  YEM: 'ye',
  ZAM: 'zm',
  ZIM: 'zw',
}

type Who = Pick<LivePlayer, 'fide_id' | 'fed'> | null | undefined

const entry = (player: Who): Entry | undefined =>
  player?.fide_id ? PLAYERS[String(player.fide_id)] : undefined

/** The player's federation, as FIDE writes it ("NOR"); null when unknown. */
export const fedOf = (player: Who): string | null =>
  player?.fed || entry(player)?.[0] || null

/** Where a federation's flag is; null for one without a flag (FIDE's own). */
export const flagUrl = (fed: string | null): string | null => {
  const iso = fed ? ISO[fed.toUpperCase()] : undefined
  return iso ? `https://flagcdn.com/w40/${iso}.png` : null
}

/** The player's photo (100 px square) and whom it is by; null when there is none. */
export const photoOf = (
  player: Who,
): { src: string; credit: string } | null => {
  const [, path, sig, credit] = entry(player) ?? []
  if (!path || !sig) return null
  return {
    src: `https://image.lichess.org/display?fmt=webp&h=100&op=thumbnail&path=${path}.webp&w=100&sig=${sig}`,
    credit: CREDITS[credit ?? -1] ?? '',
  }
}

/**
 * The flag of a player's federation. When there is none to show: nothing, or
 * with `keep` an empty space of the flag's size (so a list's names line up).
 */
export const Flag: React.FC<{
  player: Who
  className?: string
  keep?: boolean
}> = ({ player, className = '', keep = false }) => {
  const fed = fedOf(player)
  const src = flagUrl(fed)
  const [failed, setFailed] = useState(false)
  if (!src || failed)
    return keep ? (
      <span aria-hidden className={`h-3 w-[18px] shrink-0 ${className}`} />
    ) : null
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      // The site is cross-origin isolated (for the engines' threads), so an
      // image from another host has to be asked for with CORS.
      crossOrigin="anonymous"
      alt={fed ?? ''}
      title={fed ?? undefined}
      width={18}
      height={12}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`h-3 w-[18px] shrink-0 rounded-[2px] object-cover ring-1 ring-white/15 ${className}`}
    />
  )
}

/** A player's photo in a square of `size` px; a plain figure when there is none. */
export const Photo: React.FC<{
  player: Who
  size: number
  className?: string
}> = ({ player, size, className = '' }) => {
  const photo = photoOf(player)
  const [failed, setFailed] = useState(false)
  const box = `shrink-0 overflow-hidden rounded-md bg-white/[0.06] ${className}`
  if (!photo || failed)
    return (
      <span
        aria-hidden
        className={`flex items-center justify-center text-white/25 ${box}`}
        style={{ width: size, height: size }}
      >
        <span
          className="material-symbols-outlined"
          style={{ fontSize: Math.round(size * 0.7) }}
        >
          account_circle
        </span>
      </span>
    )
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={photo.src}
      alt=""
      title={photo.credit ? `Photo: ${photo.credit}` : undefined}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`object-cover ${box}`}
      style={{ width: size, height: size }}
    />
  )
}
