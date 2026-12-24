import React, {
  useState,
  useMemo,
  useEffect,
  useContext,
  useCallback,
  useRef,
} from 'react'
import Image from 'next/image'
import { motion } from 'framer-motion'
import Chessground from '@react-chess/chessground'
import { Chess } from 'chess.ts'
import {
  Opening,
  EndgameTrait,
  OpeningVariation,
  OpeningSelection,
  DrillConfiguration,
  DrillCategoryType,
  EndgamePositionDetail,
} from 'src/types'
import { ModalContainer } from '../Common/ModalContainer'
import { useTour } from 'src/contexts'
import { tourConfigs } from 'src/constants/tours'
import { WindowSizeContext } from 'src/contexts/WindowSizeContext'
import {
  trackOpeningSelectionModalOpened,
  trackOpeningSearchUsed,
  trackOpeningPreviewSelected,
  trackOpeningConfiguredAndAdded,
  trackOpeningRemovedFromSelection,
  trackDrillConfigurationCompleted,
} from 'src/lib/analytics'
import { MAIA3_OPPONENT_RATINGS } from 'src/constants/common'
import {
  ENDGAME_TRAITS,
  ENDGAME_TRAIT_LABELS,
  collectEndgamePositions,
  EndgameDataset,
  EndgameCategoryData,
  EndgameMotifData,
} from 'src/lib/endgames'
import {
  cloneDrillConfiguration,
  getDrillConfigurationSignature,
  readSavedDrillPresets,
  SavedDrillPreset,
  upsertSavedDrillPreset,
  writeSavedDrillPresets,
} from 'src/lib/savedDrills'

type MobileTab = 'browse' | 'selected'

const DEFAULT_START_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const PGN_RESULT_TOKENS = new Set(['1-0', '0-1', '1/2-1/2', '*'])

const getTraitSelectionKey = (
  openingId: string,
  variationId: string | null | undefined,
) => (variationId ? `${openingId}__${variationId}` : openingId)

const getOpeningCategory = (opening: Opening): DrillCategoryType => {
  if (opening.categoryType === 'endgame') return 'endgame'
  if (opening.categoryType === 'custom' || opening.isCustom) return 'custom'
  return 'opening'
}

const formatCategoryLabel = (category: DrillCategoryType) => {
  switch (category) {
    case 'opening':
      return 'opening'
    case 'endgame':
      return 'endgame'
    case 'custom':
      return 'custom position'
    default:
      return category
  }
}

const getMaiaOpponentName = (maiaVersion: string) =>
  MAIA3_OPPONENT_RATINGS.find((version) => version.id === maiaVersion)?.name ??
  maiaVersion

const getSelectionDetailLine = (selection: OpeningSelection) => {
  if (
    selection.opening.categoryType === 'endgame' &&
    selection.endgameTraits?.length
  ) {
    return selection.endgameTraits
      .map((trait) => ENDGAME_TRAIT_LABELS[trait])
      .join(', ')
  }

  return selection.opening.categoryType === 'custom' ? 'Custom position' : null
}

const SelectionTitle: React.FC<{
  selection: OpeningSelection
  className?: string
}> = ({ selection, className = 'text-[13px]' }) => (
  <div className="min-w-0">
    <p className={`truncate font-medium text-white ${className}`}>
      {selection.variation ? selection.variation.name : selection.opening.name}
    </p>
    {selection.variation && (
      <p className="truncate text-[11px] leading-snug text-white/55">
        {selection.opening.name}
      </p>
    )}
  </div>
)

const SelectionConfigurationLine: React.FC<{
  selection: OpeningSelection
  className?: string
}> = ({ selection, className = 'mt-1 text-[10px] text-white/50' }) => {
  const finalItem =
    selection.opening.categoryType === 'endgame'
      ? `${selection.endgamePositions?.length ?? 0} positions`
      : selection.targetMoveNumber === null
        ? '∞ moves'
        : `${selection.targetMoveNumber} moves`

  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`}>
      <span>{getMaiaOpponentName(selection.maiaVersion)}</span>
      <span className="text-white/28">·</span>
      <span className="inline-flex items-center gap-1">
        <span className="relative h-3.5 w-3.5">
          <Image
            src={
              selection.playerColor === 'white'
                ? '/assets/pieces/white king.svg'
                : '/assets/pieces/black king.svg'
            }
            fill={true}
            alt={`${selection.playerColor} king`}
          />
        </span>
        <span>{selection.playerColor === 'white' ? 'White' : 'Black'}</span>
      </span>
      <span className="text-white/28">·</span>
      <span>{finalItem}</span>
    </div>
  )
}

interface Props {
  openings: Opening[]
  /** Undefined until the endgame positions have loaded. */
  endgames?: Opening[]
  endgameDataset?: EndgameDataset
  /** Asks for the endgame positions (the Endgames tab is opened or pointed at). */
  onLoadEndgames?: () => void
  initialSelections?: OpeningSelection[]
  initialCustomDraft?: {
    input: string
    name?: string
  } | null
  onComplete: (configuration: DrillConfiguration) => void
  onClose: () => void
  /** Called when the queue changes (not for the initial selections). */
  onSelectionsChange?: (selections: OpeningSelection[]) => void
}

interface MobileOpeningPopupProps {
  opening: Opening
  variation: OpeningVariation | null
  isOpen: boolean
  onClose: () => void
  previewFen: string
  onAddOpening: (color: 'white' | 'black') => void
  onAddEndgame: () => void
  onRemove: () => void
  isSelected: boolean
  isEndgame: boolean
  selectedTraits: EndgameTrait[]
  availableTraits: EndgameTrait[]
  onToggleTrait: (trait: EndgameTrait) => void
  isDuplicate: boolean
  isAddDisabled: boolean
  disabledReason?: string
  selectedColor: 'white' | 'black'
  setSelectedColor: (color: 'white' | 'black') => void
}

const MobileOpeningPopup: React.FC<MobileOpeningPopupProps> = ({
  opening,
  variation,
  isOpen,
  onClose,
  previewFen,
  onAddOpening,
  onAddEndgame,
  onRemove,
  isSelected,
  isEndgame,
  selectedTraits,
  availableTraits,
  onToggleTrait,
  isDuplicate,
  isAddDisabled,
  disabledReason,
  selectedColor,
  setSelectedColor,
}) => {
  const addDisabled = isDuplicate || isAddDisabled
  const addTitle = isDuplicate
    ? 'Already added with same settings'
    : disabledReason || undefined

  const handleAdd = () => {
    if (isEndgame) {
      onAddEndgame()
    } else {
      onAddOpening(selectedColor)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop/90">
      <div className="mx-4 w-full max-w-sm rounded-lg border border-glass-border bg-glass p-4 backdrop-blur-md">
        <div className="mb-4">
          <h3 className="text-lg font-bold">{opening.name}</h3>
          {variation && (
            <p className="text-sm text-secondary">{variation.name}</p>
          )}
        </div>

        <div className="mb-4">
          <div className="mx-auto aspect-square w-full max-w-[200px]">
            <Chessground
              contained
              config={{
                viewOnly: true,
                fen: previewFen,
                coordinates: true,
                animation: { enabled: true, duration: 200 },
                orientation: isEndgame ? 'white' : selectedColor,
              }}
            />
          </div>
        </div>

        {!isSelected &&
          (isEndgame ? (
            <div className="mb-4">
              <p className="mb-2 text-sm font-medium">Include traits:</p>
              {availableTraits.length === 0 ? (
                <p className="text-xs text-secondary">
                  No positions available for this selection.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {availableTraits.map((trait) => {
                    const checked = selectedTraits.includes(trait)
                    return (
                      <label
                        key={trait}
                        className={`flex cursor-pointer items-center gap-2 rounded border px-3 py-2 text-sm transition-colors ${
                          checked
                            ? 'border-human-4 bg-human-4/20 text-white'
                            : 'border-glass-border bg-white/5 text-white/90 hover:bg-white/10'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-human-4"
                          checked={checked}
                          onChange={() => onToggleTrait(trait)}
                        />
                        {ENDGAME_TRAIT_LABELS[trait]}
                      </label>
                    )
                  })}
                </div>
              )}
              {selectedTraits.length === 0 && availableTraits.length > 0 && (
                <p className="mt-2 text-xs text-red-400">
                  Select at least one trait to add this endgame drill.
                </p>
              )}
            </div>
          ) : (
            <div className="mb-4">
              <p className="mb-2 text-sm font-medium">Play as:</p>
              <div className="flex gap-2">
                <button
                  onClick={() => setSelectedColor('white')}
                  className={`flex items-center gap-2 rounded border px-3 py-2 text-sm transition-colors ${
                    selectedColor === 'white'
                      ? 'border-glass-border bg-white/10 text-white'
                      : 'border-glass-border bg-white/5 text-white/90 hover:bg-white/10'
                  }`}
                >
                  <div className="relative h-4 w-4">
                    <Image
                      src="/assets/pieces/white king.svg"
                      fill={true}
                      alt="white king"
                    />
                  </div>
                  White
                </button>
                <button
                  onClick={() => setSelectedColor('black')}
                  className={`flex items-center gap-2 rounded border px-3 py-2 text-sm transition-colors ${
                    selectedColor === 'black'
                      ? 'border-glass-border bg-white/10 text-white'
                      : 'border-glass-border bg-white/5 text-white/90 hover:bg-white/10'
                  }`}
                >
                  <div className="relative h-4 w-4">
                    <Image
                      src="/assets/pieces/black king.svg"
                      fill={true}
                      alt="black king"
                    />
                  </div>
                  Black
                </button>
              </div>
            </div>
          ))}

        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 rounded border border-glass-border bg-white/5 py-2 text-sm font-medium text-white/90 backdrop-blur-sm transition-colors hover:bg-white/10"
          >
            Cancel
          </button>
          {isSelected ? (
            <button
              onClick={onRemove}
              className="flex-1 rounded border border-glass-border bg-white/5 py-2 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/10"
            >
              Remove
            </button>
          ) : (
            <button
              onClick={handleAdd}
              disabled={addDisabled}
              className="flex-1 rounded border border-glass-border bg-white/5 py-2 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              title={addTitle}
            >
              {isDuplicate ? 'Already Added' : 'Add Drill'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

const TabNavigation: React.FC<{
  activeTab: MobileTab
  setActiveTab: (tab: MobileTab) => void
  selectionsCount: number
}> = ({ activeTab, setActiveTab, selectionsCount }) => {
  const { isMobile } = useContext(WindowSizeContext)

  return (
    <div className="flex w-full border-b border-glass-border md:hidden">
      <button
        {...(isMobile ? { id: 'opening-drill-browse' } : {})}
        onClick={() => setActiveTab('browse')}
        className={`flex-1 py-3 text-sm font-medium transition-colors ${
          activeTab === 'browse'
            ? 'border-b-2 border-human-4 text-primary'
            : 'text-secondary hover:text-primary'
        }`}
      >
        Browse
      </button>
      <button
        {...(isMobile ? { id: 'opening-drill-selected' } : {})}
        onClick={() => setActiveTab('selected')}
        className={`flex-1 py-3 text-sm font-medium transition-colors ${
          activeTab === 'selected'
            ? 'border-b-2 border-human-4 text-primary'
            : 'text-secondary hover:text-primary'
        }`}
      >
        Selected ({selectionsCount})
      </button>
    </div>
  )
}

const getPresetSelection = (preset: SavedDrillPreset) =>
  preset.configuration.selections[0] ?? null

const SavedDrillPresetRow: React.FC<{
  preset: SavedDrillPreset
  isSelected: boolean
  onSelect: (preset: SavedDrillPreset) => void
  onRemove: (presetId: string) => void
}> = ({ preset, isSelected, onSelect, onRemove }) => {
  const selection = getPresetSelection(preset)

  if (!selection) {
    return null
  }

  const isEndgame = getOpeningCategory(selection.opening) === 'endgame'
  const detailLine = getSelectionDetailLine(selection)

  return (
    <div
      className={`group mx-3 mb-1 flex items-start gap-2 rounded-md px-2.5 py-2 transition-colors ${
        isSelected ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(preset)}
        className="flex min-w-0 flex-1 items-start gap-2 text-left"
      >
        {isEndgame ? (
          <span className="material-symbols-outlined mt-0.5 !text-[17px] text-human-3">
            trophy
          </span>
        ) : (
          <div className="relative mt-0.5 h-4 w-4 flex-shrink-0">
            <Image
              src={`/assets/pieces/${selection.playerColor} king.svg`}
              fill={true}
              alt={`${selection.playerColor} king`}
            />
          </div>
        )}
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[12px] font-medium leading-snug text-white/90">
            {selection.variation
              ? selection.variation.name
              : selection.opening.name}
          </span>
          {selection.variation && (
            <span className="block break-words text-[11px] leading-snug text-white/50">
              {selection.opening.name}
            </span>
          )}
          {detailLine && (
            <span className="block break-words text-[11px] leading-snug text-white/45">
              {detailLine}
            </span>
          )}
          <SelectionConfigurationLine
            selection={selection}
            className="mt-1 text-[10px] text-white/45"
          />
        </span>
      </button>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onRemove(preset.id)
        }}
        className="mt-0.5 flex-shrink-0 rounded p-1 text-white/25 transition-colors hover:bg-white/[0.05] hover:text-red-300"
        aria-label={`Remove ${preset.name}`}
        title="Remove saved drill"
      >
        <span className="material-symbols-outlined !text-[16px]">delete</span>
      </button>
    </div>
  )
}

const SavedDrillsCategory: React.FC<{
  presets: SavedDrillPreset[]
  selectedPresetId: string | null
  isCollapsed: boolean
  onToggle: () => void
  onSelect: (preset: SavedDrillPreset) => void
  onRemove: (presetId: string) => void
}> = ({
  presets,
  selectedPresetId,
  isCollapsed,
  onToggle,
  onSelect,
  onRemove,
}) => {
  if (!presets.length) {
    return null
  }

  return (
    <div>
      <div
        className="flex cursor-pointer items-center gap-1.5 px-3 pb-1 pt-5 transition-colors hover:bg-white/[0.02]"
        onClick={onToggle}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            onToggle()
          }
        }}
      >
        <span
          className={`material-symbols-outlined !text-[14px] text-white/35 transition-transform ${
            isCollapsed ? '-rotate-90' : ''
          }`}
        >
          expand_more
        </span>
        <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-white/30">
          Saved Drills
          <span className="normal-case"> ({presets.length})</span>
        </p>
      </div>
      {!isCollapsed &&
        presets.map((preset) => (
          <SavedDrillPresetRow
            key={preset.id}
            preset={preset}
            isSelected={selectedPresetId === preset.id}
            onSelect={onSelect}
            onRemove={onRemove}
          />
        ))}
    </div>
  )
}

// Left Panel - Opening Selection
const BrowsePanel: React.FC<{
  activeTab: MobileTab
  filteredOpenings: Opening[]
  previewOpening: Opening
  previewVariation: OpeningVariation | null
  setPreviewOpening: (opening: Opening) => void
  setPreviewVariation: (variation: OpeningVariation | null) => void
  setActiveTab: (tab: MobileTab) => void
  searchTerm: string
  setSearchTerm: (term: string) => void
  onOpeningClick: (opening: Opening, variation: OpeningVariation | null) => void
  onRemoveCustomOpening: (openingId: string) => void
  browseCategory: 'openings' | 'endgames' | 'custom'
  onBrowseCategoryChange: (category: 'openings' | 'endgames' | 'custom') => void
  customNameInput: string
  setCustomNameInput: (value: string) => void
  customInput: string
  setCustomInput: (value: string) => void
  customError: string | null
  onAddCustomPosition: () => void
  categoryLabel: string
  categoryLabelPlural: string
  savedDrillPresets: SavedDrillPreset[]
  selectedSavedDrillPresetId: string | null
  onSelectSavedDrillPreset: (preset: SavedDrillPreset) => void
  onRemoveSavedDrillPreset: (presetId: string) => void
  onClearSelectedSavedDrillPreset: () => void
  endgamesLoading: boolean
  onLoadEndgames?: () => void
}> = ({
  activeTab,
  filteredOpenings,
  previewOpening,
  previewVariation,
  setPreviewOpening,
  setPreviewVariation,
  setActiveTab,
  searchTerm,
  setSearchTerm,
  onOpeningClick,
  onRemoveCustomOpening,
  browseCategory,
  onBrowseCategoryChange,
  customNameInput,
  setCustomNameInput,
  customInput,
  setCustomInput,
  customError,
  onAddCustomPosition,
  categoryLabel,
  categoryLabelPlural,
  savedDrillPresets,
  selectedSavedDrillPresetId,
  onSelectSavedDrillPreset,
  onRemoveSavedDrillPreset,
  onClearSelectedSavedDrillPreset,
  endgamesLoading,
  onLoadEndgames,
}) => {
  const { isMobile } = useContext(WindowSizeContext)
  const isCustomCategory = browseCategory === 'custom'
  const [collapsedOpenings, setCollapsedOpenings] = useState<Set<string>>(
    new Set(),
  )
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(
    new Set(),
  )

  const toggleCollapse = (openingId: string) => {
    setCollapsedOpenings((prev) => {
      const next = new Set(prev)
      if (next.has(openingId)) {
        next.delete(openingId)
      } else {
        next.add(openingId)
      }
      return next
    })
  }

  const toggleCategoryCollapse = (label: string) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev)
      if (next.has(label)) {
        next.delete(label)
      } else {
        next.add(label)
      }
      return next
    })
  }

  const searchPlaceholder = `Search ${categoryLabelPlural.toLowerCase()}...`

  const savedDrillCategoryPresets = useMemo(() => {
    const activeCategory =
      browseCategory === 'endgames'
        ? 'endgame'
        : browseCategory === 'custom'
          ? 'custom'
          : 'opening'
    const loweredSearchTerm = searchTerm.trim().toLowerCase()

    return savedDrillPresets.filter((preset) => {
      const selection = getPresetSelection(preset)
      if (!selection) return false
      if (getOpeningCategory(selection.opening) !== activeCategory) return false

      if (!loweredSearchTerm) return true

      const searchableText = [
        selection.opening.name,
        selection.variation?.name,
        selection.opening.description,
        getMaiaOpponentName(selection.maiaVersion),
        selection.playerColor,
        selection.targetMoveNumber === null
          ? 'infinite moves'
          : `${selection.targetMoveNumber} moves`,
        getSelectionDetailLine(selection),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()

      return searchableText.includes(loweredSearchTerm)
    })
  }, [browseCategory, savedDrillPresets, searchTerm])

  const renderTabs = () => (
    <div className="grid w-full select-none grid-cols-3 items-center justify-between border-b border-glass-border bg-white/[0.04]">
      {[
        { label: 'Openings', value: 'openings' as const },
        { label: 'Endgames', value: 'endgames' as const },
        { label: 'Custom', value: 'custom' as const },
      ].map(({ label, value }) => {
        const isSelected = browseCategory === value
        return (
          <button
            key={value}
            type="button"
            onClick={() => {
              onBrowseCategoryChange(value)
              setActiveTab('browse')
            }}
            {...(value === 'endgames' && {
              onPointerEnter: onLoadEndgames,
              onTouchStart: onLoadEndgames,
              onFocus: onLoadEndgames,
            })}
            aria-pressed={isSelected}
            className={`relative flex-1 border-r border-white/5 px-3 py-3 text-xs font-medium transition-all duration-200 last:border-r-0 md:text-sm ${
              isSelected
                ? 'bg-white/[0.06] text-white'
                : 'bg-transparent text-white/55 hover:bg-white/[0.03] hover:text-white/90'
            }`}
          >
            <span>{label}</span>
            {isSelected && (
              <motion.div
                layoutId="browse-category-underline"
                className="absolute bottom-0 left-0 h-0.5 w-full rounded-full bg-human-4/80"
              />
            )}
          </button>
        )
      })}
    </div>
  )

  const OPENING_CATEGORIES: { label: string; ids: string[] }[] = [
    {
      label: 'Open Games (1. e4 e5)',
      ids: [
        'italian-game',
        'ruy-lopez',
        'kings-gambit',
        'scotch-game',
        'four-knights-game',
        'bishops-opening',
        'vienna-game',
        'petroff-defense',
        'philidor-defense',
      ],
    },
    {
      label: 'Semi-Open (1. e4)',
      ids: [
        'sicilian-defense',
        'french-defense',
        'caro-kann-defense',
        'scandinavian-defense',
        'alekhine-defense',
        'pirc-defense',
        'modern-defense',
      ],
    },
    {
      label: "Queen's Pawn (1. d4)",
      ids: [
        'queens-gambit',
        'catalan-opening',
        'london-system',
        'colle-system',
        'trompowsky-attack',
        'torre-attack',
      ],
    },
    {
      label: 'Indian Defenses (1. d4 Nf6)',
      ids: [
        'nimzo-indian-defense',
        'queens-indian-defense',
        'kings-indian-defense',
        'grunfeld-defense',
        'benoni-defense',
        'budapest-gambit',
        'dutch-defense',
      ],
    },
    {
      label: 'Flank Openings',
      ids: [
        'english-opening',
        'reti-opening',
        'bird-opening',
        'nimzo-larsen-attack',
        'sokolsky-opening',
        'grob-opening',
      ],
    },
  ]

  const categorizedOpenings = useMemo(() => {
    const categorized = OPENING_CATEGORIES.map((cat) => ({
      ...cat,
      openings: cat.ids
        .map((id) => filteredOpenings.find((o) => o.id === id))
        .filter(Boolean) as Opening[],
    })).filter((cat) => cat.openings.length > 0)

    const categorizedIds = new Set(OPENING_CATEGORIES.flatMap((c) => c.ids))
    const uncategorized = filteredOpenings.filter(
      (o) => !categorizedIds.has(o.id),
    )
    if (uncategorized.length > 0) {
      categorized.push({
        label: 'Other',
        ids: uncategorized.map((o) => o.id),
        openings: uncategorized,
      })
    }
    return categorized
  }, [filteredOpenings])

  if (isCustomCategory) {
    return (
      <div
        id="opening-drill-browse"
        className={`flex w-full flex-col overflow-hidden ${activeTab !== 'browse' ? 'hidden md:flex' : 'flex'} md:w-[320px] md:flex-none md:border-r md:border-glass-border`}
      >
        {renderTabs()}
        <form
          className="flex flex-col gap-2.5 px-4 pb-3 pt-3"
          onSubmit={(e) => {
            e.preventDefault()
            onAddCustomPosition()
          }}
        >
          <input
            type="text"
            value={customNameInput}
            onChange={(e) => setCustomNameInput(e.target.value)}
            placeholder="Position name"
            className="w-full rounded-md border border-white/[0.08] bg-white/[0.04] px-3 py-[9px] text-[13px] text-white placeholder-white/35 focus:outline-none focus:ring-1 focus:ring-white/15"
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Paste FEN or PGN…"
              className="flex-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-3 py-[9px] text-[13px] text-white placeholder-white/35 focus:outline-none focus:ring-1 focus:ring-white/15"
            />
            <button
              type="submit"
              className="flex-shrink-0 rounded-md bg-human-4/20 px-3.5 py-[9px] text-[12px] font-semibold text-human-2 transition-colors hover:bg-human-4/30 disabled:opacity-40"
              disabled={!customInput.trim()}
            >
              Add
            </button>
          </div>
          {customError && (
            <p className="text-[11px] text-red-400">{customError}</p>
          )}
        </form>

        <div className="px-4 pb-2">
          <div className="relative">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 !text-[16px] text-white/30">
              search
            </span>
            <input
              type="text"
              placeholder={searchPlaceholder}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-md border border-white/[0.08] bg-white/[0.04] py-[9px] pl-9 pr-3 text-[13px] text-white placeholder-white/35 focus:outline-none focus:ring-1 focus:ring-white/15"
            />
          </div>
        </div>

        <div className="red-scrollbar flex flex-1 flex-col overflow-y-auto px-2">
          <SavedDrillsCategory
            presets={savedDrillCategoryPresets}
            selectedPresetId={selectedSavedDrillPresetId}
            isCollapsed={
              searchTerm ? false : collapsedCategories.has('Saved Drills')
            }
            onToggle={() => toggleCategoryCollapse('Saved Drills')}
            onSelect={onSelectSavedDrillPreset}
            onRemove={onRemoveSavedDrillPreset}
          />
          {filteredOpenings.length === 0 &&
          savedDrillCategoryPresets.length === 0 ? (
            <div className="flex flex-1 items-center justify-center px-4 text-center text-[12px] text-white/35">
              No saved positions yet. Add a FEN or PGN above to get started.
            </div>
          ) : (
            filteredOpenings.map((opening) => {
              const openingIsBeingPreviewed =
                previewOpening.id === opening.id && !previewVariation

              return (
                <div
                  key={opening.id}
                  className={`group rounded-md transition-colors ${
                    openingIsBeingPreviewed
                      ? 'bg-white/[0.05]'
                      : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center">
                    <div
                      role="button"
                      tabIndex={0}
                      className="flex-1 cursor-pointer px-2.5 py-[8px]"
                      onClick={() => {
                        onClearSelectedSavedDrillPreset()
                        setPreviewOpening(opening)
                        setPreviewVariation(null)
                        trackOpeningPreviewSelected(
                          opening.name,
                          opening.id,
                          false,
                        )
                        if (isMobile) {
                          onOpeningClick(opening, null)
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          onClearSelectedSavedDrillPreset()
                          setPreviewOpening(opening)
                          setPreviewVariation(null)
                          trackOpeningPreviewSelected(
                            opening.name,
                            opening.id,
                            false,
                          )
                          if (isMobile) {
                            onOpeningClick(opening, null)
                          }
                        }
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-[13px] font-medium">
                              {opening.name}
                            </h3>
                            <span className="rounded bg-human-4/10 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-human-2">
                              Custom
                            </span>
                          </div>
                          <p className="text-[11px] text-white/35">
                            {opening.description}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="mr-1 flex items-center gap-0.5">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onRemoveCustomOpening(opening.id)
                        }}
                        className="rounded p-1 text-secondary/60 transition-colors hover:text-secondary"
                        title="Remove custom position"
                      >
                        <span className="material-symbols-outlined !text-[18px]">
                          delete
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    )
  }

  const renderRow = (
    label: string,
    pgn: string,
    isPreviewed: boolean,
    onSelect: () => void,
  ) => (
    <div
      className={`group flex items-center rounded-md transition-colors ${
        isPreviewed ? 'bg-white/[0.05]' : 'hover:bg-white/[0.04]'
      }`}
    >
      <div
        role="button"
        tabIndex={0}
        className="min-w-0 flex-1 cursor-pointer px-2.5 py-[8px]"
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            onSelect()
          }
        }}
      >
        <p
          className={`truncate text-[12px] ${
            isPreviewed ? 'text-white' : 'text-white/70'
          }`}
        >
          {label}
        </p>
        {pgn && <p className="truncate text-[11px] text-white/40">{pgn}</p>}
      </div>
    </div>
  )

  const selectBrowseItem = (
    opening: Opening,
    variation: OpeningVariation | null,
  ) => {
    onClearSelectedSavedDrillPreset()
    setPreviewOpening(opening)
    setPreviewVariation(variation)
    trackOpeningPreviewSelected(
      opening.name,
      opening.id,
      !!variation,
      variation?.name,
    )
    if (isMobile) {
      onOpeningClick(opening, variation)
    }
  }

  return (
    <div
      id="opening-drill-browse"
      className={`flex w-full flex-col overflow-hidden ${activeTab !== 'browse' ? 'hidden md:flex' : 'flex'} md:w-[320px] md:flex-none md:border-r md:border-glass-border`}
    >
      {renderTabs()}

      <div className="px-4 pb-2 pt-4">
        <div className="relative">
          <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[15px] text-white/35">
            search
          </span>
          <input
            type="text"
            placeholder={searchPlaceholder}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-lg border border-white/[0.08] bg-white/[0.06] py-[9px] pl-9 pr-4 text-[14px] text-white placeholder-white/35 focus:border-white/20 focus:outline-none"
          />
        </div>
      </div>

      <div
        className="red-scrollbar flex flex-1 flex-col overflow-y-auto"
        style={{ userSelect: 'none' }}
      >
        <SavedDrillsCategory
          presets={savedDrillCategoryPresets}
          selectedPresetId={selectedSavedDrillPresetId}
          isCollapsed={
            searchTerm ? false : collapsedCategories.has('Saved Drills')
          }
          onToggle={() => toggleCategoryCollapse('Saved Drills')}
          onSelect={onSelectSavedDrillPreset}
          onRemove={onRemoveSavedDrillPreset}
        />
        {browseCategory === 'endgames' && endgamesLoading && (
          <div className="flex flex-1 items-center justify-center px-4 text-center text-[12px] text-white/35">
            Loading endgames…
          </div>
        )}
        {categorizedOpenings.map((category) => {
          const isCategoryCollapsed = searchTerm
            ? false
            : collapsedCategories.has(category.label)
          return (
            <div key={category.label}>
              <div
                className="flex cursor-pointer items-center gap-1.5 px-3 pb-1 pt-5 transition-colors hover:bg-white/[0.02]"
                onClick={() => toggleCategoryCollapse(category.label)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ')
                    toggleCategoryCollapse(category.label)
                }}
              >
                <span
                  className={`material-symbols-outlined !text-[14px] text-white/35 transition-transform ${isCategoryCollapsed ? '-rotate-90' : ''}`}
                >
                  expand_more
                </span>
                <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-white/30">
                  {category.label.replace(/\s*\(.*\)$/, '')}
                  {category.label.match(/\s*(\(.*\))$/) && (
                    <span className="normal-case">
                      {' '}
                      {category.label.match(/\s*(\(.*\))$/)?.[1]}
                    </span>
                  )}
                </p>
              </div>
              {!isCategoryCollapsed &&
                category.openings.map((opening) => {
                  const openingIsBeingPreviewed =
                    previewOpening.id === opening.id && !previewVariation
                  const isCollapsed = searchTerm
                    ? false
                    : collapsedOpenings.has(opening.id)
                  const hasVariations = opening.variations.length > 0

                  return (
                    <div key={opening.id} className="px-3 pb-0.5 pt-2.5">
                      <div
                        role="button"
                        tabIndex={0}
                        className={`flex items-start gap-1.5 rounded-md px-2 py-1.5 transition-colors ${
                          openingIsBeingPreviewed
                            ? 'bg-white/[0.05]'
                            : 'cursor-pointer hover:bg-white/[0.03]'
                        }`}
                        onClick={() => selectBrowseItem(opening, null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            selectBrowseItem(opening, null)
                          }
                        }}
                      >
                        {hasVariations ? (
                          <button
                            type="button"
                            aria-label={
                              isCollapsed
                                ? `Expand ${opening.name} variations`
                                : `Collapse ${opening.name} variations`
                            }
                            className="mt-0.5 rounded p-0.5 text-white/30 transition-colors hover:bg-white/[0.05] hover:text-white/60"
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleCollapse(opening.id)
                            }}
                          >
                            <span
                              className={`material-symbols-outlined !text-[15px] transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                            >
                              expand_more
                            </span>
                          </button>
                        ) : (
                          <span className="mt-0.5 w-[23px] flex-shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-[12px] font-semibold uppercase tracking-[0.04em] ${
                              openingIsBeingPreviewed
                                ? 'text-white'
                                : 'text-white/40'
                            }`}
                          >
                            {opening.name}
                          </p>
                          {opening.pgn && hasVariations && (
                            <p className="mt-0.5 text-[12px] normal-case text-white/35">
                              {opening.pgn}
                            </p>
                          )}
                          {opening.description && (
                            <p className="mt-0.5 text-[11px] normal-case leading-snug text-white/30">
                              {opening.description}
                            </p>
                          )}
                        </div>
                      </div>

                      {!isCollapsed && (
                        <div className="pl-5">
                          {opening.variations.map((variation) => {
                            const variationIsBeingPreviewed =
                              previewOpening.id === opening.id &&
                              previewVariation?.id === variation.id

                            return (
                              <React.Fragment key={variation.id}>
                                {renderRow(
                                  variation.name,
                                  (() => {
                                    if (!variation.pgn.startsWith(opening.pgn))
                                      return variation.pgn
                                    const suffix = variation.pgn
                                      .slice(opening.pgn.length)
                                      .trim()
                                    if (!suffix) return ''
                                    // If suffix already has a move number, return as-is
                                    if (/^\d+\./.test(suffix)) return suffix
                                    const moveNumMatch = opening.pgn.match(
                                      /(\d+)\.\s*(\S+)\s*(\S+)?\s*$/,
                                    )
                                    if (!moveNumMatch) return suffix
                                    const moveNum = parseInt(moveNumMatch[1])
                                    const hasWhiteReply = !!moveNumMatch[3]
                                    if (hasWhiteReply) {
                                      return `${moveNum + 1}. ${suffix}`
                                    }
                                    return `${moveNum}. ...${suffix}`
                                  })(),
                                  variationIsBeingPreviewed,
                                  () => selectBrowseItem(opening, variation),
                                )}
                              </React.Fragment>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
const DrillStudioPanel: React.FC<{
  previewOpening: Opening
  previewVariation: OpeningVariation | null
  previewFen: string
  selectedColor: 'white' | 'black'
  setSelectedColor: (color: 'white' | 'black') => void
  addSelection: () => void
  panelLabel: string
  isDuplicate: boolean
  isAddDisabled: boolean
  disabledReason?: string
  isEndgame: boolean
  selectedTraits: EndgameTrait[]
  availableTraits: EndgameTrait[]
  onToggleTrait: (trait: EndgameTrait) => void
  selections: OpeningSelection[]
  removeSelection: (id: string) => void
  onSelectQueueItem: (selection: OpeningSelection) => void
  handleStartDrilling: () => void
  handleSaveCurrentDrill: () => void
  isCurrentDrillSaved: boolean
  canSaveCurrentDrill: boolean
  selectedMaiaVersion: (typeof MAIA3_OPPONENT_RATINGS)[0]
  setSelectedMaiaVersion: (version: (typeof MAIA3_OPPONENT_RATINGS)[0]) => void
  targetMoveNumber: number | null
  setTargetMoveNumber: (number: number | null) => void
  showTargetSlider: boolean
}> = ({
  previewOpening,
  previewVariation,
  previewFen,
  selectedColor,
  setSelectedColor,
  addSelection,
  panelLabel,
  isDuplicate,
  isAddDisabled,
  disabledReason,
  isEndgame,
  selectedTraits,
  availableTraits,
  onToggleTrait,
  selections,
  removeSelection,
  onSelectQueueItem,
  handleStartDrilling,
  handleSaveCurrentDrill,
  isCurrentDrillSaved,
  canSaveCurrentDrill,
  selectedMaiaVersion,
  setSelectedMaiaVersion,
  targetMoveNumber,
  setTargetMoveNumber,
  showTargetSlider,
}) => {
  const addDisabled = isDuplicate || isAddDisabled
  const addButtonLabel = isDuplicate ? 'Already Added' : 'Add Drill'
  const addButtonTitle = isDuplicate
    ? 'Already added with same settings'
    : disabledReason || undefined

  const renderEndgameTraitControls = () => (
    <div className="flex flex-col gap-2">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/35">
        Included Traits
      </p>
      {availableTraits.length === 0 ? (
        <p className="text-xs text-secondary">
          No positions available for this selection.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {availableTraits.map((trait) => {
            const checked = selectedTraits.includes(trait)
            return (
              <label
                key={trait}
                className={`flex cursor-pointer items-center gap-2 rounded border px-2 py-1 text-xs transition-colors md:px-3 md:py-2 md:text-sm ${
                  checked
                    ? 'border-human-4 bg-human-4/20 text-white'
                    : 'border-glass-border bg-white/5 text-white/90 hover:bg-white/10'
                }`}
              >
                <input
                  type="checkbox"
                  className="h-3 w-3 accent-human-4 md:h-4 md:w-4"
                  checked={checked}
                  onChange={() => onToggleTrait(trait)}
                />
                {ENDGAME_TRAIT_LABELS[trait]}
              </label>
            )
          })}
        </div>
      )}
      {selectedTraits.length === 0 && availableTraits.length > 0 && (
        <p className="text-xs text-red-400">
          Select at least one trait to add this endgame drill.
        </p>
      )}
    </div>
  )

  return (
    <div
      id="opening-drill-preview"
      className="hidden w-full flex-1 flex-col overflow-hidden md:flex"
    >
      <div className="flex h-full flex-col border-l border-glass-border">
        {/* Scrollable Content */}
        <div className="red-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">
          <div className="flex flex-col gap-5">
            {/* Preview: Board + Info side by side */}
            <div className="flex gap-6">
              <div className="aspect-square w-[280px] flex-shrink-0 overflow-hidden rounded-md">
                <Chessground
                  contained
                  config={{
                    viewOnly: true,
                    fen: previewFen,
                    coordinates: true,
                    animation: { enabled: true, duration: 200 },
                    orientation: isEndgame ? 'white' : selectedColor,
                  }}
                />
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div>
                  <p className="mb-0.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-white/35">
                    Preview
                  </p>
                  <h3 className="text-[17px] font-semibold text-white">
                    {previewVariation?.name || previewOpening.name}
                  </h3>
                  <p className="mt-0.5 text-[13px] text-white/45">
                    {previewVariation ? previewOpening.name : panelLabel} ·{' '}
                    {previewOpening.description}
                  </p>
                </div>

                {isEndgame ? (
                  renderEndgameTraitControls()
                ) : (
                  <div className="flex gap-1.5">
                    {(['white', 'black'] as const).map((color) => (
                      <button
                        key={color}
                        onClick={() => setSelectedColor(color)}
                        className={`flex items-center gap-1.5 rounded-md border px-3.5 py-[6px] text-[13px] font-medium capitalize transition-colors ${
                          selectedColor === color
                            ? 'border-white/20 bg-white/[0.1] text-white'
                            : 'border-white/[0.08] bg-white/[0.03] text-white/45 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="relative h-3 w-3">
                          <Image
                            src={`/assets/pieces/${color} king.svg`}
                            fill={true}
                            alt={`${color} king`}
                          />
                        </div>
                        {color}
                      </button>
                    ))}
                  </div>
                )}

                {disabledReason && !isDuplicate ? (
                  <p className="text-xs text-red-300">{disabledReason}</p>
                ) : null}
              </div>
            </div>

            {/* Settings row: Opponent + Number of Moves */}
            <div className="flex gap-5">
              <div className="flex flex-1 flex-col gap-1.5">
                <label
                  htmlFor="drill-opponent-select"
                  className="text-[12px] font-semibold uppercase tracking-[0.06em] text-white/35"
                >
                  Opponent
                </label>
                <select
                  id="drill-opponent-select"
                  value={selectedMaiaVersion.id}
                  onChange={(e) => {
                    const version = MAIA3_OPPONENT_RATINGS.find(
                      (v) => v.id === e.target.value,
                    )
                    if (version) {
                      setSelectedMaiaVersion(version)
                    }
                  }}
                  className="edge-dark-select w-full rounded-md border border-white/[0.08] bg-white/[0.06] px-2.5 py-[8px] text-[14px] text-white/90 focus:outline-none"
                >
                  {MAIA3_OPPONENT_RATINGS.map((version) => (
                    <option key={version.id} value={version.id}>
                      {version.name}
                    </option>
                  ))}
                </select>
              </div>

              {showTargetSlider ? (
                <div className="flex flex-1 flex-col gap-1.5">
                  <label className="text-[12px] font-semibold uppercase tracking-[0.06em] text-white/35">
                    Number of Moves{' '}
                    <span className="font-bold normal-case tracking-normal text-white/55">
                      {targetMoveNumber === null ? '∞' : targetMoveNumber}
                    </span>
                  </label>
                  <div className="pt-2">
                    <input
                      type="range"
                      min="5"
                      max="21"
                      value={targetMoveNumber === null ? 21 : targetMoveNumber}
                      onChange={(e) => {
                        const val = parseInt(e.target.value)
                        setTargetMoveNumber(val >= 21 ? null : val)
                      }}
                      className="w-full accent-human-4"
                    />
                    <div className="mt-1 flex justify-between text-[12px] font-medium text-white/55">
                      <span>5</span>
                      <span>∞</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 flex-col gap-1.5">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-white/35">
                    Session Type
                  </p>
                  <p className="text-[13px] leading-relaxed text-white/50">
                    Endgame drills use the selected traits and position pools
                    instead of a target move count.
                  </p>
                </div>
              )}
            </div>

            {/* Add Drill button */}
            <button
              onClick={addSelection}
              disabled={addDisabled}
              title={addButtonTitle}
              className="w-full rounded-md bg-human-4/80 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-human-4 disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-white/30 2xl:w-auto 2xl:px-10"
            >
              {addButtonLabel}
            </button>

            {/* Queue */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/35">
                  Queue
                </p>
                <span className="rounded-full bg-human-4/[0.08] px-3 py-0.5 text-xxs font-semibold text-human-2">
                  {selections.length}
                </span>
              </div>

              {selections.length === 0 ? (
                <div className="rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-4 py-10 text-center text-[14px] text-secondary">
                  Select drills from the library to begin.
                </div>
              ) : (
                <div className="grid max-h-48 grid-cols-1 gap-1 overflow-y-auto xl:grid-cols-2">
                  {selections.map((selection) => {
                    const detailLine = getSelectionDetailLine(selection)

                    const isActive =
                      previewOpening.id === selection.opening.id &&
                      (selection.variation
                        ? previewVariation?.id === selection.variation.id
                        : !previewVariation)

                    return (
                      <div
                        key={selection.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectQueueItem(selection)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ')
                            onSelectQueueItem(selection)
                        }}
                        className={`flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-[7px] transition-colors ${
                          isActive
                            ? 'bg-white/[0.08]'
                            : 'bg-white/[0.04] hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <SelectionTitle selection={selection} />
                          {detailLine && (
                            <p className="truncate text-[11px] text-white/40">
                              {detailLine}
                            </p>
                          )}
                          <SelectionConfigurationLine selection={selection} />
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            removeSelection(selection.id)
                          }}
                          className="flex-shrink-0 text-white/25 transition-colors hover:text-white"
                        >
                          <span className="material-symbols-outlined !text-[14px]">
                            close
                          </span>
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Fixed footer: Start button */}
        <div className="flex-shrink-0 border-t border-white/[0.06] px-6 pb-5 pt-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleSaveCurrentDrill}
              disabled={!canSaveCurrentDrill}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] px-4 py-3 text-[13px] font-semibold text-white/75 transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              title={isCurrentDrillSaved ? 'Saved' : 'Save'}
            >
              <span className="material-symbols-outlined !text-[17px]">
                {isCurrentDrillSaved ? 'bookmark' : 'bookmark_add'}
              </span>
              <span>{isCurrentDrillSaved ? 'Saved' : 'Save'}</span>
            </button>
            <button
              onClick={handleStartDrilling}
              disabled={selections.length === 0}
              className="flex-1 rounded-lg bg-human-4/85 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-human-4 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/35"
            >
              Start Drilling ({selections.length}{' '}
              {selections.length === 1 ? 'selection' : 'selections'})
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

const SelectedPanel: React.FC<{
  activeTab: MobileTab
  selections: OpeningSelection[]
  removeSelection: (id: string) => void
  handleStartDrilling: () => void
  handleSaveCurrentDrill: () => void
  isCurrentDrillSaved: boolean
  canSaveCurrentDrill: boolean
  selectedMaiaVersion: (typeof MAIA3_OPPONENT_RATINGS)[0]
  setSelectedMaiaVersion: (version: (typeof MAIA3_OPPONENT_RATINGS)[0]) => void
  targetMoveNumber: number | null
  setTargetMoveNumber: (number: number | null) => void
  categoryLabel: string
  categoryLabelPlural: string
  showTargetSlider: boolean
}> = ({
  activeTab,
  selections,
  removeSelection,
  handleStartDrilling,
  handleSaveCurrentDrill,
  isCurrentDrillSaved,
  canSaveCurrentDrill,
  selectedMaiaVersion,
  setSelectedMaiaVersion,
  targetMoveNumber,
  setTargetMoveNumber,
  categoryLabel,
  categoryLabelPlural,
  showTargetSlider,
}) => (
  <div
    id="opening-drill-selected"
    className={`min-h-0 w-full flex-1 flex-col overflow-hidden ${activeTab !== 'selected' ? 'hidden' : 'flex'}`}
  >
    <div className="flex h-16 flex-col justify-center gap-1 border-b border-glass-border p-4">
      <h2 className="text-lg font-bold">Selected ({selections.length})</h2>
      <p className="text-xs text-secondary">Tap to remove</p>
    </div>

    {/* Compact selections list - with constrained scrolling */}
    <div className="flex flex-1 flex-col overflow-hidden">
      {selections.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <p className="max-w-xs px-4 text-center text-xs text-secondary md:text-sm">
            No {categoryLabelPlural.toLowerCase()} selected yet. Choose from the
            Browse tab to start drilling.
          </p>
        </div>
      ) : (
        <div className="red-scrollbar flex-1 overflow-y-auto">
          <div className="flex w-full flex-col">
            {selections.map((selection) => {
              const isEndgameSelection =
                getOpeningCategory(selection.opening) === 'endgame'
              const detailLine = getSelectionDetailLine(selection)

              return (
                <div
                  key={selection.id}
                  className="flex items-center justify-between border-b border-white/5 p-3 transition-colors md:px-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2">
                      {isEndgameSelection ? (
                        <span className="material-symbols-outlined text-base text-human-3 md:text-lg">
                          trophy
                        </span>
                      ) : (
                        <div className="relative h-4 w-4 flex-shrink-0 md:h-5 md:w-5">
                          <Image
                            src={
                              selection.playerColor === 'white'
                                ? '/assets/pieces/white king.svg'
                                : '/assets/pieces/black king.svg'
                            }
                            fill={true}
                            alt={`${selection.playerColor} king`}
                          />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="min-w-0">
                            <SelectionTitle
                              selection={selection}
                              className="text-xs md:text-sm"
                            />
                          </div>
                          {selection.opening.isCustom && (
                            <span className="rounded border border-human-4/40 bg-human-4/10 px-2 py-0.5 text-xxs font-semibold uppercase tracking-wide text-human-2">
                              Custom
                            </span>
                          )}
                        </div>
                        {detailLine && (
                          <p className="text-xs text-white/70">{detailLine}</p>
                        )}
                        <SelectionConfigurationLine
                          selection={selection}
                          className="mt-1 text-xxs text-secondary"
                        />
                      </div>
                    </div>
                  </div>
                  <button
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        removeSelection(selection.id)
                      }
                    }}
                    onClick={() => removeSelection(selection.id)}
                    className="ml-2 text-secondary transition-colors hover:text-white"
                  >
                    <span className="material-symbols-outlined !text-lg">
                      close
                    </span>
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>

    {/* Fixed button section - always visible */}
    <div className="flex-shrink-0 border-t border-glass-border p-3 md:p-4">
      {/* Opponent Selection */}
      <div className="mb-3 md:mb-4">
        <p className="mb-1 text-xs font-medium md:mb-2 md:text-sm">Opponent:</p>
        <select
          value={selectedMaiaVersion.id}
          onChange={(e) => {
            const version = MAIA3_OPPONENT_RATINGS.find(
              (v) => v.id === e.target.value,
            )
            if (version) {
              setSelectedMaiaVersion(version)
            }
          }}
          className="edge-dark-select w-full rounded border border-glass-border bg-white/5 p-2 text-xs text-white/90 backdrop-blur-sm focus:outline-none focus:ring-1 focus:ring-white/20 md:text-sm"
        >
          {MAIA3_OPPONENT_RATINGS.map((version) => (
            <option key={version.id} value={version.id}>
              {version.name}
            </option>
          ))}
        </select>
      </div>

      {/* Number of Moves Configuration */}
      {showTargetSlider && (
        <div className="mb-3 md:mb-4">
          <p className="mb-1 text-xs font-medium md:mb-2 md:text-sm">
            Number of Moves:{' '}
            {targetMoveNumber === null ? '∞' : targetMoveNumber}
          </p>
          <input
            type="range"
            min="5"
            max="21"
            value={targetMoveNumber === null ? 21 : targetMoveNumber}
            onChange={(e) => {
              const val = parseInt(e.target.value)
              setTargetMoveNumber(val >= 21 ? null : val)
            }}
            className="w-full accent-human-4"
          />
          <div className="mt-1.5 flex justify-between text-[13px] font-medium text-white/60">
            <span>5</span>
            <span>∞</span>
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleSaveCurrentDrill}
          disabled={!canSaveCurrentDrill}
          className="flex items-center justify-center gap-1 rounded border border-glass-border bg-white/5 px-3 py-2 text-xs font-medium text-white/80 backdrop-blur-sm transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          title={isCurrentDrillSaved ? 'Saved' : 'Save'}
        >
          <span className="material-symbols-outlined !text-[16px]">
            {isCurrentDrillSaved ? 'bookmark' : 'bookmark_add'}
          </span>
          <span>{isCurrentDrillSaved ? 'Saved' : 'Save'}</span>
        </button>
        <button
          onClick={handleStartDrilling}
          disabled={selections.length === 0}
          className="flex-1 rounded border border-glass-border bg-white/5 py-2 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Start Drilling ({selections.length}{' '}
          {selections.length === 1 ? 'selection' : 'selections'})
        </button>
      </div>
    </div>
  </div>
)

const NO_ENDGAMES: Opening[] = []

export const OpeningSelectionModal: React.FC<Props> = ({
  openings,
  endgames: loadedEndgames,
  endgameDataset,
  onLoadEndgames,
  initialSelections = [],
  initialCustomDraft = null,
  onComplete,
  onClose,
  onSelectionsChange,
}) => {
  const { startTour } = useTour()
  const { isMobile } = useContext(WindowSizeContext)
  const endgamesLoading = loadedEndgames === undefined
  const endgames = loadedEndgames ?? NO_ENDGAMES
  const linkedDraftOpening = useMemo<Opening | null>(
    () =>
      initialCustomDraft?.input
        ? {
            id: 'linked-custom-draft',
            name: initialCustomDraft.name?.trim() || 'Custom Position',
            description: 'Linked custom position draft.',
            fen: initialCustomDraft.input,
            pgn: '',
            variations: [],
            isCustom: true,
            setupFen: initialCustomDraft.input,
            categoryType: 'custom',
          }
        : null,
    [initialCustomDraft],
  )

  const normalizedOpenings = useMemo(
    () =>
      openings.map((opening) => ({
        ...opening,
        categoryType: opening.categoryType ?? 'opening',
      })),
    [openings],
  )

  const normalizedEndgames = useMemo(
    () =>
      endgames.map((endgame) => ({
        ...endgame,
        categoryType: endgame.categoryType ?? 'endgame',
      })),
    [endgames],
  )

  const firstInitialSelection = initialSelections[0] ?? null
  const initialSelectionCategory = firstInitialSelection
    ? getOpeningCategory(firstInitialSelection.opening)
    : null

  const initialCustomOpenings = useMemo(() => {
    const builtInIds = new Set([
      ...normalizedOpenings.map((opening) => opening.id),
      ...normalizedEndgames.map((endgame) => endgame.id),
    ])

    const unique = new Map<string, Opening>()

    initialSelections.forEach((selection) => {
      const selectionOpening = selection.opening
      if (!builtInIds.has(selectionOpening.id)) {
        unique.set(selectionOpening.id, {
          ...selectionOpening,
          variations: (selectionOpening.variations || []).map((variation) => ({
            ...variation,
            isCustom: true,
          })),
          isCustom: true,
          categoryType: 'custom',
        })
      }
    })

    if (linkedDraftOpening) {
      unique.set(linkedDraftOpening.id, linkedDraftOpening)
    }

    return Array.from(unique.values())
  }, [
    initialSelections,
    linkedDraftOpening,
    normalizedEndgames,
    normalizedOpenings,
  ])

  const fallbackOpening = useMemo<Opening>(
    () => ({
      id: 'custom-fallback-position',
      name: 'Custom Position',
      description: 'Create a custom drill to get started.',
      fen: DEFAULT_START_FEN,
      pgn: '',
      variations: [],
      isCustom: true,
      categoryType: 'custom',
    }),
    [],
  )

  const [customOpenings, setCustomOpenings] = useState<Opening[]>(
    initialCustomOpenings,
  )
  const [selections, setSelections] =
    useState<OpeningSelection[]>(initialSelections)
  const reportedInitialSelections = useRef(false)
  useEffect(() => {
    if (!reportedInitialSelections.current) {
      reportedInitialSelections.current = true
      return
    }
    onSelectionsChange?.(selections)
  }, [selections])
  const [endgameTraitSelections, setEndgameTraitSelections] = useState<
    Record<string, EndgameTrait[]>
  >(() => {
    const initial: Record<string, EndgameTrait[]> = {}
    initialSelections.forEach((selection) => {
      if (
        (selection.opening.categoryType ?? 'opening') === 'endgame' &&
        selection.endgameTraits
      ) {
        const key = getTraitSelectionKey(
          selection.opening.id,
          selection.variation?.id ?? null,
        )
        initial[key] = selection.endgameTraits
      }
    })
    return initial
  })

  const hasOpenings = normalizedOpenings.length > 0
  const hasEndgames = normalizedEndgames.length > 0

  const initialBrowseCategory: 'openings' | 'endgames' | 'custom' =
    linkedDraftOpening
      ? 'custom'
      : initialSelectionCategory === 'opening'
        ? 'openings'
        : initialSelectionCategory === 'endgame'
          ? 'endgames'
          : initialSelectionCategory === 'custom'
            ? 'custom'
            : hasOpenings
              ? 'openings'
              : hasEndgames
                ? 'endgames'
                : 'custom'

  const [browseCategory, setBrowseCategory] = useState<
    'openings' | 'endgames' | 'custom'
  >(initialBrowseCategory)

  const initialPreview = useMemo(() => {
    if (firstInitialSelection) {
      const selectionOpening = firstInitialSelection.opening
      const selectionIsUsable =
        selectionOpening.categoryType !== 'endgame' ||
        selectionOpening.endgameMeta

      if (selectionIsUsable) {
        return selectionOpening
      }
    }

    if (initialBrowseCategory === 'custom') {
      return initialCustomOpenings[0] ?? fallbackOpening
    }

    if (initialBrowseCategory === 'endgames') {
      return normalizedEndgames[0] ?? fallbackOpening
    }

    return normalizedOpenings[0] ?? fallbackOpening
  }, [
    fallbackOpening,
    firstInitialSelection,
    initialBrowseCategory,
    initialCustomOpenings,
    normalizedEndgames,
    normalizedOpenings,
  ])

  const initialPreviewVariation =
    firstInitialSelection && initialPreview === firstInitialSelection.opening
      ? (firstInitialSelection.variation ?? null)
      : null
  const defaultMaiaVersion =
    MAIA3_OPPONENT_RATINGS[9] ?? MAIA3_OPPONENT_RATINGS[0]
  const initialMaiaVersion = firstInitialSelection?.maiaVersion
    ? (MAIA3_OPPONENT_RATINGS.find(
        (model) => model.id === firstInitialSelection.maiaVersion,
      ) ?? defaultMaiaVersion)
    : defaultMaiaVersion
  const initialTargetMoves = firstInitialSelection?.targetMoveNumber ?? 10
  const initialSelectedColor: 'white' | 'black' =
    firstInitialSelection?.playerColor ?? 'white'

  const [previewOpening, setPreviewOpening] = useState<Opening>(initialPreview)
  const [previewVariation, setPreviewVariation] =
    useState<OpeningVariation | null>(initialPreviewVariation)
  const [selectedMaiaVersion, setSelectedMaiaVersion] =
    useState(initialMaiaVersion)
  const [selectedColor, setSelectedColor] = useState<'white' | 'black'>(
    initialBrowseCategory === 'endgames' ? 'white' : initialSelectedColor,
  )
  const [targetMoveNumber, setTargetMoveNumber] = useState<number | null>(
    initialTargetMoves,
  )
  const [searchTerm, setSearchTerm] = useState('')
  const [activeTab, setActiveTab] = useState<MobileTab>('browse')
  const [initialTourCheck, setInitialTourCheck] = useState(false)
  const [hasTrackedModalOpen, setHasTrackedModalOpen] = useState(false)
  const [mobilePopupOpening, setMobilePopupOpening] = useState<Opening | null>(
    null,
  )
  const [mobilePopupVariation, setMobilePopupVariation] =
    useState<OpeningVariation | null>(null)
  const [mobilePopupOpen, setMobilePopupOpen] = useState(false)
  const [customNameInput, setCustomNameInput] = useState(
    initialCustomDraft?.name ?? '',
  )
  const [customInput, setCustomInput] = useState(
    initialCustomDraft?.input ?? '',
  )
  const [customError, setCustomError] = useState<string | null>(null)
  const [savedDrillPresets, setSavedDrillPresets] = useState<
    SavedDrillPreset[]
  >([])
  const [selectedSavedDrillPresetId, setSelectedSavedDrillPresetId] = useState<
    string | null
  >(null)

  useEffect(() => {
    setSavedDrillPresets(readSavedDrillPresets())
  }, [])

  useEffect(() => {
    if (browseCategory === 'endgames') onLoadEndgames?.()
  }, [browseCategory, onLoadEndgames])

  // The Endgames tab opened before the endgame positions loaded previews
  // another position; preview the first endgame once they are in.
  useEffect(() => {
    if (
      browseCategory === 'endgames' &&
      getOpeningCategory(previewOpening) !== 'endgame' &&
      normalizedEndgames[0]
    ) {
      setPreviewOpening(normalizedEndgames[0])
      setPreviewVariation(null)
    }
  }, [browseCategory, normalizedEndgames, previewOpening])

  const getDefaultPreviewByCategory = useCallback(
    (category: 'openings' | 'endgames' | 'custom'): Opening => {
      if (category === 'openings') {
        return normalizedOpenings[0] ?? fallbackOpening
      }
      if (category === 'endgames') {
        return normalizedEndgames[0] ?? fallbackOpening
      }
      return customOpenings[0] ?? fallbackOpening
    },
    [customOpenings, normalizedEndgames, normalizedOpenings, fallbackOpening],
  )

  const handleBrowseCategoryChange = useCallback(
    (
      category: 'openings' | 'endgames' | 'custom',
      options: { preservePreview?: boolean } = {},
    ) => {
      const { preservePreview = false } = options

      setBrowseCategory(category)
      setSearchTerm('')
      setMobilePopupOpen(false)
      setMobilePopupOpening(null)
      setMobilePopupVariation(null)
      setSelectedSavedDrillPresetId(null)

      if (!preservePreview) {
        const nextPreview = getDefaultPreviewByCategory(category)
        setPreviewOpening(nextPreview)
        setPreviewVariation(null)
        if (category === 'endgames') {
          setSelectedColor('white')
        }
      }

      if (category !== 'endgames') {
        setEndgameTraitSelections({})
      }

      setSelections((prevSelections) => {
        if (!prevSelections.length) return prevSelections
        const selectionCategory = getOpeningCategory(prevSelections[0].opening)
        return selectionCategory === category ? prevSelections : []
      })
    },
    [
      getDefaultPreviewByCategory,
      setPreviewOpening,
      setPreviewVariation,
      setBrowseCategory,
      setSearchTerm,
      setSelectedColor,
      setMobilePopupOpen,
      setMobilePopupOpening,
      setMobilePopupVariation,
      setEndgameTraitSelections,
      setSelections,
    ],
  )

  const activeSelectionCategory = useMemo<DrillCategoryType | null>(() => {
    if (selections.length === 0) {
      return null
    }

    const first = selections[0]
    return getOpeningCategory(first.opening)
  }, [selections])

  const resolveCategoryData = useCallback(
    (opening: Opening): EndgameCategoryData | null => {
      if (opening.categoryType !== 'endgame' || !opening.endgameMeta) {
        return null
      }

      const fromDataset =
        endgameDataset?.categoryMap[opening.endgameMeta.categorySlug]
      if (fromDataset) {
        return fromDataset
      }

      return {
        slug: opening.endgameMeta.categorySlug,
        name: opening.endgameMeta.categoryName,
        traits: opening.endgameMeta.traits ?? {},
        motifs:
          opening.endgameMeta.motifs?.map((motif) => ({
            slug: motif.subcategorySlug,
            name: motif.subcategoryName,
            traits: motif.traits ?? {},
          })) ?? [],
      }
    },
    [endgameDataset],
  )

  const resolveMotifData = useCallback(
    (
      opening: Opening,
      variation: OpeningVariation | null,
    ): EndgameMotifData | null => {
      if (opening.categoryType !== 'endgame' || !variation?.endgameMeta) {
        return null
      }

      const categoryFromDataset =
        endgameDataset?.categoryMap[variation.endgameMeta.categorySlug]
      if (categoryFromDataset) {
        const fromMap =
          endgameDataset?.motifMap[
            `${variation.endgameMeta.categorySlug}/${variation.endgameMeta.subcategorySlug}`
          ]
        if (fromMap) {
          return fromMap
        }
      }

      const category = resolveCategoryData(opening)
      if (!category) return null

      const fallback =
        category.motifs.find(
          (motif) => motif.slug === variation.endgameMeta?.subcategorySlug,
        ) ??
        (variation.endgameMeta
          ? {
              slug: variation.endgameMeta.subcategorySlug,
              name: variation.endgameMeta.subcategoryName,
              traits: variation.endgameMeta.traits ?? {},
            }
          : null)

      return fallback ? { ...fallback } : null
    },
    [endgameDataset, resolveCategoryData],
  )

  const getAvailableEndgameTraits = useCallback(
    (opening: Opening, variation: OpeningVariation | null): EndgameTrait[] => {
      if (opening.categoryType !== 'endgame') return []

      const category = resolveCategoryData(opening)
      if (!category) return []

      const motif = variation ? resolveMotifData(opening, variation) : null
      const sourceTraits = motif ? motif.traits : category.traits

      return ENDGAME_TRAITS.filter(
        (trait) => (sourceTraits[trait]?.length ?? 0) > 0,
      )
    },
    [resolveCategoryData, resolveMotifData],
  )

  const getSelectedEndgameTraits = useCallback(
    (opening: Opening, variation: OpeningVariation | null): EndgameTrait[] => {
      const available = getAvailableEndgameTraits(opening, variation)
      if (!available.length) return []

      const key = getTraitSelectionKey(opening.id, variation?.id ?? null)
      const stored = endgameTraitSelections[key]

      if (stored === undefined) {
        return available
      }

      const filtered = stored.filter((trait) => available.includes(trait))
      if (filtered.length === 0) {
        return stored.length === 0 ? [] : available
      }
      return filtered
    },
    [endgameTraitSelections, getAvailableEndgameTraits],
  )

  const updateEndgameTraitSelection = useCallback(
    (
      openingId: string,
      variationId: string | null,
      nextTraits: EndgameTrait[],
    ) => {
      setEndgameTraitSelections((prev) => ({
        ...prev,
        [getTraitSelectionKey(openingId, variationId)]: nextTraits,
      }))
    },
    [],
  )

  const buildEndgamePositions = useCallback(
    (
      opening: Opening,
      variation: OpeningVariation | null,
      traits: EndgameTrait[],
    ): EndgamePositionDetail[] => {
      const category = resolveCategoryData(opening)
      if (!category || !traits.length) return []

      const motif = variation ? resolveMotifData(opening, variation) : null
      return collectEndgamePositions(category, motif, traits)
    },
    [resolveCategoryData, resolveMotifData],
  )

  const getEndgamePreviewFen = useCallback(
    (
      opening: Opening,
      variation: OpeningVariation | null,
      traits: EndgameTrait[],
    ): string => {
      const positions = buildEndgamePositions(opening, variation, traits)
      if (positions.length > 0) {
        return positions[0].fen
      }
      return variation?.fen ?? opening.fen
    },
    [buildEndgamePositions],
  )

  const handleAddCustomPosition = () => {
    const rawInput = customInput.trim()

    if (!rawInput) {
      setCustomError('Enter a PGN or FEN to create a custom drill.')
      return
    }

    const inputLines = rawInput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)

    let detectedFen: string | undefined
    let remainingInput = ''

    if (inputLines.length > 0) {
      const potentialFen = inputLines[0]
      const fenTokens = potentialFen.split(/\s+/)
      if (fenTokens.length === 6 && potentialFen.includes('/')) {
        const fenTester = new Chess()
        try {
          if (fenTester.load(potentialFen)) {
            detectedFen = potentialFen
            inputLines.shift()
            remainingInput = inputLines.join(' ')
          }
        } catch (error) {
          // treat as PGN if parsing fails
        }
      }
    }

    if (!detectedFen) {
      remainingInput = rawInput
    }

    const chess = new Chess()

    if (detectedFen) {
      try {
        if (!chess.load(detectedFen)) {
          setCustomError('The supplied FEN could not be parsed.')
          return
        }
      } catch (error) {
        setCustomError('The supplied FEN could not be parsed.')
        return
      }
    } else {
      chess.load(DEFAULT_START_FEN)
    }

    let parsedPgn = ''

    if (remainingInput) {
      const sanitizedMoves = remainingInput
        .replace(/\{[^}]*\}/g, ' ')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\$\d+/g, ' ')
        .replace(/\d+\.\.\.|\d+\./g, ' ')
        .replace(/\r?\n/g, ' ')
        .split(/\s+/)
        .filter((token) => token && !PGN_RESULT_TOKENS.has(token))

      if (sanitizedMoves.length === 0) {
        setCustomError(
          'Unable to parse the PGN input. Please check the moves provided.',
        )
        return
      }

      for (const moveToken of sanitizedMoves) {
        try {
          const moveResult = chess.move(moveToken, { sloppy: true })
          if (!moveResult) {
            setCustomError(`Could not apply move "${moveToken}" from the PGN.`)
            return
          }
        } catch (error) {
          setCustomError(`Could not apply move "${moveToken}" from the PGN.`)
          return
        }
      }

      parsedPgn = sanitizedMoves.join(' ')
    }

    const finalFen = chess.fen()
    const generatedId = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const trimmedCustomName = customNameInput.trim()

    const newOpening: Opening = {
      id: generatedId,
      name: trimmedCustomName || `Custom Position ${customOpenings.length + 1}`,
      description:
        detectedFen && !parsedPgn
          ? 'Custom drill created from a supplied FEN.'
          : 'Custom drill created from PGN input.',
      fen: finalFen,
      pgn: parsedPgn,
      variations: [],
      isCustom: true,
      setupFen: detectedFen,
      categoryType: 'custom',
    }

    const duplicate = customOpenings.some(
      (opening) =>
        opening.fen === newOpening.fen &&
        opening.pgn === newOpening.pgn &&
        opening.setupFen === newOpening.setupFen,
    )

    if (duplicate) {
      setCustomError('You already saved a custom drill with the same position.')
      return
    }

    setCustomOpenings((prev) => [newOpening, ...prev])
    setPreviewOpening(newOpening)
    setPreviewVariation(null)
    setCustomNameInput('')
    setCustomInput('')
    setCustomError(null)
    handleBrowseCategoryChange('custom', { preservePreview: true })
    setActiveTab('browse')
  }

  const handleRemoveCustomOpening = (openingId: string) => {
    const remainingCustom = customOpenings.filter(
      (opening) => opening.id !== openingId,
    )

    const fallbackCandidates = [
      ...remainingCustom,
      ...normalizedOpenings,
      ...normalizedEndgames,
    ]

    const nextPreview = fallbackCandidates.find(
      (opening) => opening.id !== openingId,
    )

    setCustomOpenings(remainingCustom)
    setSelections((prev) =>
      prev.filter((selection) => selection.opening.id !== openingId),
    )

    if (remainingCustom.length === 0 && browseCategory === 'custom') {
      const fallbackCategory = hasOpenings
        ? 'openings'
        : hasEndgames
          ? 'endgames'
          : 'custom'
      handleBrowseCategoryChange(fallbackCategory, { preservePreview: true })
    }

    if (previewOpening.id === openingId) {
      const updatedPreview = nextPreview || fallbackOpening
      setPreviewOpening(updatedPreview)
      setPreviewVariation(null)
      if ((updatedPreview.categoryType ?? 'opening') === 'endgame') {
        setSelectedColor('white')
      }
    }

    if (mobilePopupOpening?.id === openingId) {
      setMobilePopupOpen(false)
      setMobilePopupOpening(null)
      setMobilePopupVariation(null)
    }
  }
  const categoryLabel =
    browseCategory === 'endgames'
      ? 'Endgame'
      : browseCategory === 'custom'
        ? 'Position'
        : 'Opening'
  const categoryLabelPlural =
    categoryLabel === 'Endgame'
      ? 'Endgames'
      : categoryLabel === 'Opening'
        ? 'Openings'
        : 'Positions'

  const previewPanelLabel = useMemo(() => {
    if (previewOpening.isCustom || previewOpening.categoryType === 'custom') {
      return 'Position'
    }
    if (previewOpening.categoryType === 'endgame') {
      return 'Endgame'
    }
    if (previewOpening.categoryType === 'opening') {
      return 'Opening'
    }
    return categoryLabel
  }, [previewOpening.isCustom, previewOpening.categoryType, categoryLabel])
  // Check if user has completed the tour on initial load
  useEffect(() => {
    if (!initialTourCheck) {
      setInitialTourCheck(true)
      if (typeof window !== 'undefined') {
        const completedTours = JSON.parse(
          localStorage.getItem('maia-completed-tours') || '[]',
        )

        if (!completedTours.includes('openingDrill')) {
          startTour(
            tourConfigs.openingDrill.id,
            tourConfigs.openingDrill.steps,
            false,
          )
        }
      }
    }
  }, [initialTourCheck, startTour])

  // Track modal opened
  useEffect(() => {
    if (!hasTrackedModalOpen) {
      trackOpeningSelectionModalOpened('page_load', initialSelections.length)
      setHasTrackedModalOpen(true)
    }
  }, [hasTrackedModalOpen, initialSelections.length])

  const handleStartTour = () => {
    startTour(tourConfigs.openingDrill.id, tourConfigs.openingDrill.steps, true)
  }

  const previewFen = useMemo(() => {
    if (previewOpening.categoryType === 'endgame') {
      const traits = getSelectedEndgameTraits(previewOpening, previewVariation)
      return getEndgamePreviewFen(previewOpening, previewVariation, traits)
    }

    return previewVariation ? previewVariation.fen : previewOpening.fen
  }, [
    getEndgamePreviewFen,
    getSelectedEndgameTraits,
    previewOpening,
    previewVariation,
  ])

  const basePositions = useMemo(() => {
    if (browseCategory === 'custom') return customOpenings
    if (browseCategory === 'endgames') return normalizedEndgames
    return normalizedOpenings
  }, [browseCategory, customOpenings, normalizedEndgames, normalizedOpenings])

  const filteredOpenings = useMemo(() => {
    if (!searchTerm) return basePositions
    const lowered = searchTerm.toLowerCase()
    const filtered = basePositions.filter(
      (opening) =>
        opening.name.toLowerCase().includes(lowered) ||
        opening.description.toLowerCase().includes(lowered) ||
        opening.variations.some((variation) =>
          variation.name.toLowerCase().includes(lowered),
        ),
    )

    if (searchTerm) {
      trackOpeningSearchUsed(searchTerm, filtered.length)
    }

    return filtered
  }, [basePositions, searchTerm])

  useEffect(() => {
    const availableOpenings = [
      ...customOpenings,
      ...normalizedOpenings,
      ...normalizedEndgames,
    ]

    if (!availableOpenings.length) return

    const previewExists = availableOpenings.some(
      (opening) => opening.id === previewOpening.id,
    )

    if (!previewExists) {
      setPreviewOpening(availableOpenings[0])
      setPreviewVariation(null)
    }
  }, [
    customOpenings,
    normalizedOpenings,
    normalizedEndgames,
    previewOpening.id,
  ])

  const findMatchingSelection = useCallback(
    (
      opening: Opening,
      variation: OpeningVariation | null,
      {
        playerColor = selectedColor,
        maiaVersion = selectedMaiaVersion.id,
        targetMoves = targetMoveNumber,
        traits = [],
      }: {
        playerColor?: 'white' | 'black'
        maiaVersion?: string
        targetMoves?: number | null
        traits?: EndgameTrait[]
      } = {},
    ) => {
      const category = getOpeningCategory(opening)
      const normalizedTraits = [...traits].sort().join('|')

      return (
        selections.find((selection) => {
          if (selection.opening.id !== opening.id) return false
          if ((selection.variation?.id ?? null) !== (variation?.id ?? null)) {
            return false
          }
          if (selection.maiaVersion !== maiaVersion) return false

          if (category === 'endgame') {
            const existingTraits = [...(selection.endgameTraits ?? [])]
              .sort()
              .join('|')
            return existingTraits === normalizedTraits
          }

          return (
            selection.playerColor === playerColor &&
            selection.targetMoveNumber === targetMoves
          )
        }) ?? null
      )
    },
    [selectedColor, selectedMaiaVersion.id, selections, targetMoveNumber],
  )

  const isDuplicateSelection = useCallback(
    (
      opening: Opening,
      variation: OpeningVariation | null,
      traits: EndgameTrait[] = [],
    ) => !!findMatchingSelection(opening, variation, { traits }),
    [findMatchingSelection],
  )

  const addSelection = () => {
    const category = getOpeningCategory(previewOpening)
    // While the endgames load, the Endgames tab still previews the last
    // position, which is not an endgame.
    if (browseCategory === 'endgames' && category !== 'endgame') return
    if (
      activeSelectionCategory &&
      activeSelectionCategory !== category &&
      selections.length > 0
    ) {
      return
    }

    if (category === 'endgame') {
      const selectedTraits = getSelectedEndgameTraits(
        previewOpening,
        previewVariation,
      )
      if (!selectedTraits.length) return

      if (
        isDuplicateSelection(previewOpening, previewVariation, selectedTraits)
      )
        return

      const positions = buildEndgamePositions(
        previewOpening,
        previewVariation,
        selectedTraits,
      )
      if (!positions.length) return

      const scope = previewVariation ? 'motif' : 'category'

      const newSelection: OpeningSelection = {
        id: `endgame-${previewOpening.id}-${previewVariation?.id || 'all'}-${selectedTraits.slice().sort().join('-')}-${
          selectedMaiaVersion.id
        }`,
        opening: previewOpening,
        variation: previewVariation,
        playerColor: 'white',
        maiaVersion: selectedMaiaVersion.id,
        targetMoveNumber: null,
        endgameTraits: selectedTraits,
        endgamePositions: positions,
        endgameScope: scope,
      }

      setSelections([...selections, newSelection])
      if (isMobile) {
        setActiveTab('selected')
      }
      return
    }

    if (isDuplicateSelection(previewOpening, previewVariation)) return

    const newSelection: OpeningSelection = {
      id: `${previewOpening.id}-${previewVariation?.id || 'main'}-${selectedColor}-${selectedMaiaVersion.id}`,
      opening: previewOpening,
      variation: previewVariation,
      playerColor: selectedColor,
      maiaVersion: selectedMaiaVersion.id,
      targetMoveNumber,
    }

    if (!previewOpening.isCustom) {
      trackOpeningConfiguredAndAdded(
        previewOpening.name,
        selectedColor,
        selectedMaiaVersion.id,
        targetMoveNumber,
        previewVariation?.name,
      )
    }

    setSelections([...selections, newSelection])
    if (isMobile) {
      setActiveTab('selected')
    }
  }

  const removeSelection = (selectionId: string) => {
    const selectionToRemove = selections.find((s) => s.id === selectionId)
    if (selectionToRemove) {
      trackOpeningRemovedFromSelection(
        selectionToRemove.opening.name,
        selectionId,
      )
    }
    setSelections(selections.filter((s) => s.id !== selectionId))
  }

  const handleMobileOpeningClick = (
    opening: Opening,
    variation: OpeningVariation | null,
  ) => {
    setMobilePopupOpening(opening)
    setMobilePopupVariation(variation)
    setMobilePopupOpen(true)
  }

  const handleMobilePopupAddOpening = (color: 'white' | 'black') => {
    if (!mobilePopupOpening) return

    if (
      activeSelectionCategory &&
      activeSelectionCategory !== getOpeningCategory(mobilePopupOpening) &&
      selections.length > 0
    ) {
      return
    }

    if (
      findMatchingSelection(mobilePopupOpening, mobilePopupVariation, {
        playerColor: color,
      })
    ) {
      return
    }

    const newSelection: OpeningSelection = {
      id: `${mobilePopupOpening.id}-${mobilePopupVariation?.id || 'main'}-${color}-${selectedMaiaVersion.id}`,
      opening: mobilePopupOpening,
      variation: mobilePopupVariation,
      playerColor: color,
      maiaVersion: selectedMaiaVersion.id,
      targetMoveNumber,
    }

    setSelections([...selections, newSelection])
    setMobilePopupOpen(false)
    setMobilePopupOpening(null)
    setMobilePopupVariation(null)
    if (isMobile) {
      setActiveTab('selected')
    }
  }

  const handleMobilePopupAddEndgame = () => {
    if (!mobilePopupOpening) return

    if (
      activeSelectionCategory &&
      activeSelectionCategory !== getOpeningCategory(mobilePopupOpening) &&
      selections.length > 0
    ) {
      return
    }

    const traits = getSelectedEndgameTraits(
      mobilePopupOpening,
      mobilePopupVariation,
    )
    if (!traits.length) return

    if (
      isDuplicateSelection(mobilePopupOpening, mobilePopupVariation, traits)
    ) {
      return
    }

    const positions = buildEndgamePositions(
      mobilePopupOpening,
      mobilePopupVariation,
      traits,
    )
    if (!positions.length) return

    const scope = mobilePopupVariation ? 'motif' : 'category'

    const newSelection: OpeningSelection = {
      id: `endgame-${mobilePopupOpening.id}-${mobilePopupVariation?.id || 'all'}-${traits.slice().sort().join('-')}-${
        selectedMaiaVersion.id
      }`,
      opening: mobilePopupOpening,
      variation: mobilePopupVariation,
      playerColor: 'white',
      maiaVersion: selectedMaiaVersion.id,
      targetMoveNumber: null,
      endgameTraits: traits,
      endgamePositions: positions,
      endgameScope: scope,
    }

    setSelections([...selections, newSelection])
    setMobilePopupOpen(false)
    setMobilePopupOpening(null)
    setMobilePopupVariation(null)
    if (isMobile) {
      setActiveTab('selected')
    }
  }

  const handleMobilePopupRemove = () => {
    if (!mobilePopupOpening) return

    const traits =
      getOpeningCategory(mobilePopupOpening) === 'endgame'
        ? getSelectedEndgameTraits(mobilePopupOpening, mobilePopupVariation)
        : []

    const selectionToRemove = findMatchingSelection(
      mobilePopupOpening,
      mobilePopupVariation,
      {
        traits,
      },
    )

    if (selectionToRemove) {
      removeSelection(selectionToRemove.id)
    }

    setMobilePopupOpen(false)
    setMobilePopupOpening(null)
    setMobilePopupVariation(null)
  }

  const isOpeningSelected = (
    opening: Opening,
    variation: OpeningVariation | null,
    traits: EndgameTrait[] = [],
  ) => {
    return !!findMatchingSelection(opening, variation, { traits })
  }

  const persistSavedDrillPresets = useCallback(
    (nextPresets: SavedDrillPreset[]) => {
      setSavedDrillPresets(writeSavedDrillPresets(nextPresets))
    },
    [],
  )

  // The drill currently configured in the preview (opening + variation + the
  // live opponent / color / move-count settings). Saving uses this when the
  // queue is empty so tweaking a loaded preset's settings can be saved as a
  // distinct drill — its signature already keys on rating, color and moves.
  const currentDrillSelection = useMemo<OpeningSelection | null>(() => {
    const category = getOpeningCategory(previewOpening)

    if (category === 'endgame') {
      const selectedTraits = getSelectedEndgameTraits(
        previewOpening,
        previewVariation,
      )
      if (!selectedTraits.length) return null

      const positions = buildEndgamePositions(
        previewOpening,
        previewVariation,
        selectedTraits,
      )
      if (!positions.length) return null

      return {
        id: `endgame-${previewOpening.id}-${previewVariation?.id || 'all'}-${selectedTraits
          .slice()
          .sort()
          .join('-')}-${selectedMaiaVersion.id}`,
        opening: previewOpening,
        variation: previewVariation,
        playerColor: 'white',
        maiaVersion: selectedMaiaVersion.id,
        targetMoveNumber: null,
        endgameTraits: selectedTraits,
        endgamePositions: positions,
        endgameScope: previewVariation ? 'motif' : 'category',
      }
    }

    return {
      id: `${previewOpening.id}-${previewVariation?.id || 'main'}-${selectedColor}-${selectedMaiaVersion.id}`,
      opening: previewOpening,
      variation: previewVariation,
      playerColor: selectedColor,
      maiaVersion: selectedMaiaVersion.id,
      targetMoveNumber,
    }
  }, [
    previewOpening,
    previewVariation,
    selectedColor,
    selectedMaiaVersion.id,
    targetMoveNumber,
    getSelectedEndgameTraits,
    buildEndgamePositions,
  ])

  // What "Save" acts on: the queue when it has drills, otherwise the single
  // drill configured in the preview.
  const drillsToSave = useMemo<OpeningSelection[]>(() => {
    if (selections.length > 0) return selections
    return currentDrillSelection ? [currentDrillSelection] : []
  }, [selections, currentDrillSelection])

  const canSaveCurrentDrill = drillsToSave.length > 0

  const currentSelectionSignatures = useMemo(
    () =>
      drillsToSave.map((selection) =>
        getDrillConfigurationSignature({ selections: [selection] }),
      ),
    [drillsToSave],
  )

  const isCurrentDrillSaved = useMemo(
    () =>
      currentSelectionSignatures.length > 0 &&
      currentSelectionSignatures.every((signature) =>
        savedDrillPresets.some((preset) => preset.signature === signature),
      ),
    [currentSelectionSignatures, savedDrillPresets],
  )

  const hydrateCustomOpeningsFromSelections = useCallback(
    (nextSelections: OpeningSelection[]) => {
      const savedCustomOpenings = nextSelections
        .map((selection) => selection.opening)
        .filter(
          (opening) =>
            opening.isCustom ||
            (opening.categoryType ?? 'opening') === 'custom',
        )
        .map((opening) => ({
          ...opening,
          isCustom: true,
          categoryType: 'custom' as const,
          variations: (opening.variations || []).map((variation) => ({
            ...variation,
            isCustom: true,
          })),
        }))

      if (!savedCustomOpenings.length) {
        return
      }

      setCustomOpenings((previousCustomOpenings) => {
        const merged = new Map<string, Opening>()

        previousCustomOpenings.forEach((opening) => {
          merged.set(opening.id, opening)
        })

        savedCustomOpenings.forEach((opening) => {
          merged.set(opening.id, opening)
        })

        return Array.from(merged.values())
      })
    },
    [],
  )

  const handleSelectSavedDrillPreset = useCallback(
    (preset: SavedDrillPreset) => {
      const configuration = cloneDrillConfiguration(preset.configuration)
      const selection = configuration.selections[0] ?? null

      if (!selection) {
        return
      }

      hydrateCustomOpeningsFromSelections([selection])
      setSelectedSavedDrillPresetId(preset.id)

      if (
        getOpeningCategory(selection.opening) === 'endgame' &&
        selection.endgameTraits
      ) {
        const key = getTraitSelectionKey(
          selection.opening.id,
          selection.variation?.id ?? null,
        )
        setEndgameTraitSelections((previousSelections) => ({
          ...previousSelections,
          [key]: selection.endgameTraits ?? [],
        }))
      }

      const category = getOpeningCategory(selection.opening)
      setBrowseCategory(
        category === 'endgame'
          ? 'endgames'
          : category === 'custom'
            ? 'custom'
            : 'openings',
      )
      setPreviewOpening(selection.opening)
      setPreviewVariation(selection.variation ?? null)
      setSelectedColor(category === 'endgame' ? 'white' : selection.playerColor)
      setTargetMoveNumber(selection.targetMoveNumber)
      setSelectedMaiaVersion(
        MAIA3_OPPONENT_RATINGS.find(
          (version) => version.id === selection.maiaVersion,
        ) ?? defaultMaiaVersion,
      )
      setSearchTerm('')

      if (isMobile) {
        setMobilePopupOpening(selection.opening)
        setMobilePopupVariation(selection.variation ?? null)
        setMobilePopupOpen(true)
      } else {
        setMobilePopupOpen(false)
        setMobilePopupOpening(null)
        setMobilePopupVariation(null)
      }

      setActiveTab('browse')
    },
    [defaultMaiaVersion, hydrateCustomOpeningsFromSelections, isMobile],
  )

  const handleSaveCurrentDrill = useCallback(() => {
    if (!drillsToSave.length) {
      return
    }

    const nextPresets = upsertSavedDrillPreset(
      { selections: drillsToSave },
      savedDrillPresets,
    )
    persistSavedDrillPresets(nextPresets)
  }, [drillsToSave, persistSavedDrillPresets, savedDrillPresets])

  const handleRemoveSavedDrillPreset = useCallback(
    (presetId: string) => {
      persistSavedDrillPresets(
        savedDrillPresets.filter((preset) => preset.id !== presetId),
      )
      setSelectedSavedDrillPresetId((currentPresetId) =>
        currentPresetId === presetId ? null : currentPresetId,
      )
    },
    [persistSavedDrillPresets, savedDrillPresets],
  )

  const startDrillConfiguration = useCallback(
    (configuration: DrillConfiguration) => {
      if (configuration.selections.length === 0) {
        return
      }

      const clonedConfiguration = cloneDrillConfiguration(configuration)
      const drillSelections = clonedConfiguration.selections

      if (drillSelections.length === 0) {
        return
      }

      // Track drill configuration completion
      const uniqueOpenings = new Set(drillSelections.map((s) => s.opening.id))
        .size
      const numericTargets = drillSelections
        .map((selection) =>
          typeof selection.targetMoveNumber === 'number'
            ? selection.targetMoveNumber
            : null,
        )
        .filter((value): value is number => value !== null)
      const averageTargetMoves =
        numericTargets.length > 0
          ? numericTargets.reduce((sum, value) => sum + value, 0) /
            numericTargets.length
          : 0
      const maiaVersionsUsed = [
        ...new Set(drillSelections.map((s) => s.maiaVersion)),
      ]
      const colorDistribution = drillSelections.reduce(
        (acc, s) => {
          acc[s.playerColor]++
          return acc
        },
        { white: 0, black: 0 },
      )

      trackDrillConfigurationCompleted(
        drillSelections.length,
        drillSelections.length,
        uniqueOpenings,
        averageTargetMoves,
        maiaVersionsUsed,
        colorDistribution,
      )

      onComplete(clonedConfiguration)
    },
    [onComplete],
  )

  const handleStartDrilling = () => {
    if (selections.length === 0) {
      return
    }

    startDrillConfiguration({ selections })
  }

  const previewCategoryType = getOpeningCategory(previewOpening)
  const previewAvailableTraits =
    previewOpening.categoryType === 'endgame'
      ? getAvailableEndgameTraits(previewOpening, previewVariation)
      : []
  const previewSelectedTraits =
    previewOpening.categoryType === 'endgame'
      ? getSelectedEndgameTraits(previewOpening, previewVariation)
      : []
  const categoryMismatch =
    selections.length > 0 &&
    activeSelectionCategory !== null &&
    activeSelectionCategory !== previewCategoryType
  const previewIsDuplicate =
    previewOpening.categoryType === 'endgame'
      ? isDuplicateSelection(
          previewOpening,
          previewVariation,
          previewSelectedTraits,
        )
      : isDuplicateSelection(previewOpening, previewVariation)
  const previewAddDisabled =
    categoryMismatch ||
    (previewOpening.categoryType === 'endgame' &&
      (previewSelectedTraits.length === 0 ||
        previewAvailableTraits.length === 0))
  const previewDisabledReason = categoryMismatch
    ? `Cannot mix ${formatCategoryLabel(
        activeSelectionCategory,
      )} drills with ${formatCategoryLabel(previewCategoryType)} drills.`
    : previewOpening.categoryType === 'endgame' &&
        previewSelectedTraits.length === 0
      ? 'Select at least one trait.'
      : previewOpening.categoryType === 'endgame' &&
          previewAvailableTraits.length === 0
        ? 'No positions available for this selection.'
        : undefined

  const mobileCategory = mobilePopupOpening
    ? getOpeningCategory(mobilePopupOpening)
    : null
  const mobileAvailableTraits =
    mobilePopupOpening && mobilePopupOpening.categoryType === 'endgame'
      ? getAvailableEndgameTraits(mobilePopupOpening, mobilePopupVariation)
      : []
  const mobileSelectedTraits =
    mobilePopupOpening && mobilePopupOpening.categoryType === 'endgame'
      ? getSelectedEndgameTraits(mobilePopupOpening, mobilePopupVariation)
      : []
  const mobileCategoryMismatch =
    !!mobilePopupOpening &&
    selections.length > 0 &&
    activeSelectionCategory !== null &&
    mobileCategory !== null &&
    activeSelectionCategory !== mobileCategory
  const mobileIsDuplicate =
    mobilePopupOpening && mobilePopupOpening.categoryType === 'endgame'
      ? isDuplicateSelection(
          mobilePopupOpening,
          mobilePopupVariation,
          mobileSelectedTraits,
        )
      : mobilePopupOpening
        ? isDuplicateSelection(mobilePopupOpening, mobilePopupVariation)
        : false
  const mobileAddDisabled =
    mobileCategoryMismatch ||
    (mobilePopupOpening?.categoryType === 'endgame' &&
      (mobileSelectedTraits.length === 0 || mobileAvailableTraits.length === 0))
  const mobileDisabledReason = mobileCategoryMismatch
    ? `Cannot mix ${formatCategoryLabel(
        activeSelectionCategory,
      )} drills with ${mobileCategory ? formatCategoryLabel(mobileCategory) : 'this'} drills.`
    : mobilePopupOpening?.categoryType === 'endgame' &&
        mobileSelectedTraits.length === 0
      ? 'Select at least one trait.'
      : mobilePopupOpening?.categoryType === 'endgame' &&
          mobileAvailableTraits.length === 0
        ? 'No positions available for this selection.'
        : undefined
  const mobilePreviewFen =
    mobilePopupOpening?.categoryType === 'endgame'
      ? getEndgamePreviewFen(
          mobilePopupOpening,
          mobilePopupVariation,
          mobileSelectedTraits,
        )
      : mobilePopupVariation
        ? mobilePopupVariation.fen
        : (mobilePopupOpening?.fen ?? DEFAULT_START_FEN)

  return (
    // Setting up drills takes a while (pasting positions from another
    // window, choosing colours and ratings), so a click outside the modal
    // mustn't throw that away; it closes with its close button.
    <ModalContainer
      className="!z-10"
      dismiss={onClose}
      dismissOnBackdrop={false}
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="relative flex h-[90vh] max-h-[900px] w-[98vw] max-w-[1320px] flex-col items-start justify-start overflow-hidden rounded-xl border border-glass-border bg-[#171513] shadow-[0_30px_90px_rgba(0,0,0,0.5)] backdrop-blur-md md:h-[90vh]"
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.05), rgba(255,255,255,0.01) 22%, rgba(255,255,255,0) 38%), radial-gradient(ellipse 140% 120% at 50% -10%, rgba(255,255,255,0.06) 0%, transparent 48%), radial-gradient(ellipse 180% 160% at 0% 100%, rgba(127, 29, 29, 0.09) 0%, transparent 70%)',
          }}
        />
        <button
          onClick={onClose}
          className="absolute right-4 top-4 z-10 text-secondary transition-colors hover:text-primary"
        >
          <span className="material-symbols-outlined">close</span>
        </button>

        {/* Header Section */}
        <div
          id="opening-drill-modal"
          className="flex w-full items-center justify-between border-b border-glass-border px-6 pb-3.5 pt-[18px]"
        >
          <div>
            <h1 className="text-[19px] font-semibold text-primary">
              Drill with Maia
            </h1>
            <p className="mt-0.5 text-[13px] text-secondary">
              Select drills, configure settings, practice against Maia-3.
            </p>
          </div>
        </div>

        {/* Mobile Tab Navigation */}
        <TabNavigation
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          selectionsCount={selections.length}
        />

        {/* Main Content - Responsive Layout */}
        {/* On a phone the Selected tab takes this area's place: left in, its
            empty box would push the selections to the foot of the dialog. */}
        <div
          className={`w-full flex-1 grid-cols-1 overflow-hidden md:grid-cols-[320px_minmax(0,1fr)] ${activeTab === 'selected' ? 'hidden md:grid' : 'grid'}`}
        >
          <BrowsePanel
            activeTab={activeTab}
            filteredOpenings={filteredOpenings}
            previewOpening={previewOpening}
            previewVariation={previewVariation}
            setPreviewOpening={setPreviewOpening}
            setPreviewVariation={setPreviewVariation}
            setActiveTab={setActiveTab}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            onOpeningClick={handleMobileOpeningClick}
            onRemoveCustomOpening={handleRemoveCustomOpening}
            browseCategory={browseCategory}
            onBrowseCategoryChange={handleBrowseCategoryChange}
            customNameInput={customNameInput}
            setCustomNameInput={setCustomNameInput}
            customInput={customInput}
            setCustomInput={setCustomInput}
            customError={customError}
            onAddCustomPosition={handleAddCustomPosition}
            categoryLabel={categoryLabel}
            categoryLabelPlural={categoryLabelPlural}
            savedDrillPresets={savedDrillPresets}
            selectedSavedDrillPresetId={selectedSavedDrillPresetId}
            onSelectSavedDrillPreset={handleSelectSavedDrillPreset}
            onRemoveSavedDrillPreset={handleRemoveSavedDrillPreset}
            onClearSelectedSavedDrillPreset={() =>
              setSelectedSavedDrillPresetId(null)
            }
            endgamesLoading={endgamesLoading}
            onLoadEndgames={onLoadEndgames}
          />
          <DrillStudioPanel
            previewOpening={previewOpening}
            previewVariation={previewVariation}
            previewFen={previewFen}
            selectedColor={selectedColor}
            setSelectedColor={setSelectedColor}
            addSelection={addSelection}
            panelLabel={previewPanelLabel}
            isDuplicate={previewIsDuplicate}
            isAddDisabled={previewAddDisabled}
            disabledReason={previewDisabledReason}
            isEndgame={previewOpening.categoryType === 'endgame'}
            selectedTraits={previewSelectedTraits}
            availableTraits={previewAvailableTraits}
            onToggleTrait={(trait) => {
              const current = new Set(previewSelectedTraits)
              if (current.has(trait)) {
                current.delete(trait)
              } else {
                current.add(trait)
              }
              updateEndgameTraitSelection(
                previewOpening.id,
                previewVariation?.id ?? null,
                Array.from(current),
              )
            }}
            selections={selections}
            removeSelection={removeSelection}
            onSelectQueueItem={(selection) => {
              setPreviewOpening(selection.opening)
              setPreviewVariation(selection.variation ?? null)
              setSelectedColor(selection.playerColor)
              setTargetMoveNumber(selection.targetMoveNumber)
              const maiaVersion = MAIA3_OPPONENT_RATINGS.find(
                (version) => version.id === selection.maiaVersion,
              )
              if (maiaVersion) {
                setSelectedMaiaVersion(maiaVersion)
              }
            }}
            handleStartDrilling={handleStartDrilling}
            handleSaveCurrentDrill={handleSaveCurrentDrill}
            isCurrentDrillSaved={isCurrentDrillSaved}
            canSaveCurrentDrill={canSaveCurrentDrill}
            selectedMaiaVersion={selectedMaiaVersion}
            setSelectedMaiaVersion={setSelectedMaiaVersion}
            targetMoveNumber={targetMoveNumber}
            setTargetMoveNumber={setTargetMoveNumber}
            showTargetSlider={browseCategory === 'openings'}
          />
        </div>

        {/* Mobile-only Selected Panel */}
        <div
          className={`w-full md:hidden ${activeTab === 'selected' ? 'flex min-h-0 flex-1 flex-col' : ''}`}
        >
          <SelectedPanel
            activeTab={activeTab}
            selections={selections}
            removeSelection={removeSelection}
            handleStartDrilling={handleStartDrilling}
            selectedMaiaVersion={selectedMaiaVersion}
            setSelectedMaiaVersion={setSelectedMaiaVersion}
            targetMoveNumber={targetMoveNumber}
            setTargetMoveNumber={setTargetMoveNumber}
            categoryLabel={categoryLabel}
            categoryLabelPlural={categoryLabelPlural}
            showTargetSlider={browseCategory === 'openings'}
            handleSaveCurrentDrill={handleSaveCurrentDrill}
            isCurrentDrillSaved={isCurrentDrillSaved}
            canSaveCurrentDrill={canSaveCurrentDrill}
          />
        </div>

        {/* Mobile Opening Popup */}
        {mobilePopupOpening && (
          <MobileOpeningPopup
            opening={mobilePopupOpening}
            variation={mobilePopupVariation}
            isOpen={mobilePopupOpen}
            onClose={() => {
              setMobilePopupOpen(false)
              setMobilePopupOpening(null)
              setMobilePopupVariation(null)
            }}
            previewFen={mobilePreviewFen}
            onAddOpening={handleMobilePopupAddOpening}
            onAddEndgame={handleMobilePopupAddEndgame}
            onRemove={handleMobilePopupRemove}
            isSelected={isOpeningSelected(
              mobilePopupOpening,
              mobilePopupVariation,
              mobileSelectedTraits,
            )}
            isEndgame={mobilePopupOpening.categoryType === 'endgame'}
            selectedTraits={mobileSelectedTraits}
            availableTraits={mobileAvailableTraits}
            onToggleTrait={(trait) => {
              if (!mobilePopupOpening) return
              const key = getTraitSelectionKey(
                mobilePopupOpening.id,
                mobilePopupVariation?.id ?? null,
              )
              const current = new Set(mobileSelectedTraits)
              if (current.has(trait)) {
                current.delete(trait)
              } else {
                current.add(trait)
              }
              updateEndgameTraitSelection(
                mobilePopupOpening.id,
                mobilePopupVariation?.id ?? null,
                Array.from(current),
              )
            }}
            isDuplicate={mobileIsDuplicate}
            isAddDisabled={mobileAddDisabled}
            disabledReason={mobileDisabledReason}
            selectedColor={selectedColor}
            setSelectedColor={setSelectedColor}
          />
        )}
      </motion.div>
    </ModalContainer>
  )
}
