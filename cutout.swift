// Stellt das Tier auf einem Foto frei (Vision, wie „Motiv freistellen“ in Fotos) und
// schreibt ein zugeschnittenes PNG mit Transparenz. Aufruf: cutout <ein.jpg> <aus.png>
import CoreImage
import Foundation
import Vision

let args = CommandLine.arguments
guard args.count == 3, let input = CIImage(contentsOf: URL(fileURLWithPath: args[1])) else {
    FileHandle.standardError.write("Aufruf: cutout <ein.jpg> <aus.png>\n".data(using: .utf8)!); exit(2)
}
let handler = VNImageRequestHandler(ciImage: input)
let req = VNGenerateForegroundInstanceMaskRequest()
try handler.perform([req])
guard let obs = req.results?.first, !obs.allInstances.isEmpty else {
    FileHandle.standardError.write("kein Motiv gefunden: \(args[1])\n".data(using: .utf8)!); exit(1)
}
// größtes Motiv nehmen (sonst kämen Nachbarfische oder Äste mit)
var best = obs.allInstances.first!, bestArea = 0
for i in obs.allInstances {
    let m = try obs.generateScaledMaskForImage(forInstances: [i], from: handler)
    let w = CVPixelBufferGetWidth(m), h = CVPixelBufferGetHeight(m)
    CVPixelBufferLockBaseAddress(m, .readOnly)
    let base = CVPixelBufferGetBaseAddress(m)!.assumingMemoryBound(to: Float32.self), row = CVPixelBufferGetBytesPerRow(m) / 4
    var area = 0
    for y in stride(from: 0, to: h, by: 4) { for x in stride(from: 0, to: w, by: 4) where base[y * row + x] > 0.5 { area += 1 } }
    CVPixelBufferUnlockBaseAddress(m, .readOnly)
    if area > bestArea { bestArea = area; best = i }
}
let buf = try obs.generateMaskedImage(ofInstances: [best], from: handler, croppedToInstancesExtent: true)
let ci = CIImage(cvPixelBuffer: buf)
let ctx = CIContext()
try ctx.writePNGRepresentation(of: ci, to: URL(fileURLWithPath: args[2]), format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
