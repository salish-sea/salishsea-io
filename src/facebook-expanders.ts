/**
 * What hides part of a Facebook post: collapsed comments and replies, and a long comment
 * cut short. The bookmarklet clicks these (src/bookmarklet.ts), and the reader counts the
 * ones left (api/facebook-post.ts). An installed bookmarklet keeps the pattern it was
 * installed with.
 */
export const EXPANDERS = /^(view ((more|all|previous) (\d+ )?|\d+ (more )?)(comments?|repl(y|ies))|\d+ (more )?repl(y|ies)|see more$)/i;
