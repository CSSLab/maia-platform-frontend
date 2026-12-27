import React from 'react'
import { useSettings } from 'src/contexts/SettingsContext'

export const GameplaySettings: React.FC = () => {
  const { settings, updateSetting } = useSettings()

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-glass-border bg-glass p-5">
      <h3 className="text-lg font-semibold text-white/95">Gameplay</h3>

      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <span className="text-sm font-medium text-white/90">
            Confirm Moves
          </span>
          <p className="text-xs text-white/70">
            Ask before each of your moves is played, in games against Maia and
            in Hand and Brain, premoves included. Your clock keeps running while
            you decide.
          </p>
        </div>
        <label
          htmlFor="move-confirmation-toggle"
          className="relative inline-flex shrink-0 cursor-pointer items-center"
        >
          <input
            id="move-confirmation-toggle"
            type="checkbox"
            checked={!!settings.moveConfirmation}
            onChange={() =>
              updateSetting('moveConfirmation', !settings.moveConfirmation)
            }
            className="peer sr-only"
          />
          <div className="peer h-6 w-11 rounded-full bg-white/10 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-white/20 after:bg-white after:transition-all after:content-[''] peer-checked:bg-red-500/40 peer-checked:after:translate-x-full peer-checked:after:border-white peer-checked:after:bg-red-400 peer-focus:outline-none"></div>
          <span className="sr-only">Toggle move confirmation</span>
        </label>
      </div>
    </div>
  )
}
