import { useContext } from 'react'
import toast from 'react-hot-toast'

import { TreeControllerContext } from 'src/contexts/TreeControllerContext'

/**
 * One action on a phone's game bar: an icon over a word, a full-height target
 * for a thumb without the bulk of a button. `confirm` is a practice action's
 * second step.
 */
export const BarAction: React.FC<{
  icon: string
  label: string
  title: string
  onClick: () => void
  onBlur?: () => void
  disabled?: boolean
  tone?: 'plain' | 'danger' | 'confirm'
}> = ({ icon, label, title, onClick, onBlur, disabled, tone = 'plain' }) => (
  <button
    onClick={onClick}
    onBlur={onBlur}
    disabled={disabled}
    title={title}
    className={`flex h-12 min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-1 transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-30 ${
      tone === 'confirm'
        ? 'bg-human-4 text-white'
        : tone === 'danger'
          ? 'text-rose-300 active:bg-rose-500/10'
          : 'text-white/75 active:bg-white/10'
    }`}
  >
    <span className="material-symbols-outlined !text-[20px] !leading-none">
      {icon}
    </span>
    <span className="max-w-full truncate px-1 text-[10px] font-medium leading-none tracking-wide">
      {label}
    </span>
  </button>
)

/** Turns the board around. */
export const FlipAction: React.FC = () => {
  const { orientation, setOrientation } = useContext(TreeControllerContext)
  return (
    <BarAction
      icon="swap_vert"
      label="Flip"
      title="Flip the board"
      onClick={() =>
        setOrientation(orientation === 'white' ? 'black' : 'white')
      }
    />
  )
}

/** Whether Maia moves at once or takes its time, as a person would. */
export const ThinkingTimeAction: React.FC<{
  simulateMaiaTime: boolean
  setSimulateMaiaTime: (value: boolean) => void
}> = ({ simulateMaiaTime, setSimulateMaiaTime }) => (
  <BarAction
    icon={simulateMaiaTime ? 'hourglass_empty' : 'bolt'}
    label={simulateMaiaTime ? 'Human pace' : 'Instant'}
    title="Maia thinking time"
    onClick={() => {
      setSimulateMaiaTime(!simulateMaiaTime)
      toast(
        simulateMaiaTime
          ? 'Maia now moves instantly'
          : 'Maia now takes time over its moves, as a person would',
        { id: 'maia-thinking-time', duration: 2000 },
      )
    }}
  />
)
