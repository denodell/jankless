/**
 * The most base64 sent to a page in one message. Chrome drops the DevTools connection when a message
 * reaches 100MB, and the browser is lost with it. About 700 screenshots at 1280x720 are enough. Small
 * batches also keep down the copies of each message that Node and the browser hold on the way.
 */
const MAX_BATCH_CHARS = 4_000_000;

/** Splits base64 images into groups small enough to send, in order, with each group's first index. */
export function batches(images: string[], max = MAX_BATCH_CHARS): { from: number; images: string[] }[] {
  const groups: { from: number; images: string[] }[] = [];
  let size = 0;
  images.forEach((image, i) => {
    const group = groups[groups.length - 1];
    // An image over the limit still goes, on its own.
    if (group && size + image.length <= max) {
      group.images.push(image);
      size += image.length;
    } else {
      groups.push({ from: i, images: [image] });
      size = image.length;
    }
  });
  return groups;
}
