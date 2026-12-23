export const isUpload = (image: string | null | undefined) => !!image?.startsWith("/api/picture/");

/** A picture from a paste or drop, if there is one. */
export const pictureIn = (data: DataTransfer | null) => [...(data?.files ?? [])].find((f) => f.type.startsWith("image/"));

/** Makes a small copy. Redrawing it also leaves behind anything a phone hid inside, like where it was taken. */
export async function shrink(file: Blob, max = 640): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#fff"; // jpegs have no see-through
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(img, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!small) throw new Error("no picture");
    return small;
  } catch {
    throw new Error("Couldn't read that picture. Try a screenshot of it instead.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
