/** PixelPipeline: what upstream's store asks our parts for. They import the store, so it can't import them: they put themselves in here */
export const ppHooks = {
  /** the tabs that were open the last time → true when there are some (files-Tabs.tsx) */
  firstTabs: async (): Promise<boolean> => false
};
