/** The four intro cards. Text and where to point; used only by the lazy Intro chunk. */
export interface IntroStep {
  text: string;
  /** CSS selectors of elements that already exist, best first; null for a centred card. */
  target: string[] | null;
}

export function introSteps(phone: boolean, seat: number | null): IntroStep[] {
  return [
    {
      text: 'Welcome to room 310. Tap a free chair (it shows a +), pick your hours, then tap Book.',
      target: ['.room-stage', '.map-in', '.map']
    },
    {
      text: 'Pick the day and the hour here. The number on each hour is how many people are in.',
      target: [phone ? '.dock' : '.hour']
    },
    {
      text: 'Need the whole week? Pick a chair, then switch on Every day this week. Tap a day to leave it out.',
      target: null
    },
    {
      text:
        seat === null
          ? 'Week shows who is in, busy hours and your stats. The menu (your name) has Help.'
          : `Seat ${seat} is yours. Tap it and choose I'm away when you are out. Week shows who is in.`,
      target: [phone ? '.wkbtn' : '.tabs.four']
    }
  ];
}
