/** Which tools' pictures belong in the gallery. A module of its own: the session's worker decides with it, the engine checks with it. */
const isStudioTool = (name: string): boolean => /^(superdao__studio__|studio_)/.test(name)

/**
 * Tools that only LOOK at images (reading a file, a page, a screen, a video) return image attachments too, but those are not things
 * the agent made. They are never collected, or every screenshot and every viewed photo would flood the gallery.
 */
const VIEWER_TOOL = /^(read|codemode|bash|pi__things__.*|pi__terminals__.*|read_image|view_image|look_video|web_fetch|web_search|x_search|screenshot|computer.*|.*screenshot.*|browser_.*|terminal_browser.*|.*browser.*snapshot.*)$/i
export const isCollectable = (name: string): boolean => !isStudioTool(name) && !VIEWER_TOOL.test(name)
