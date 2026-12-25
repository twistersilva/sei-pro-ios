// Reexporta só o ícone do app gerado pelo Xcode, em RGB de 8 bits por canal.
import Foundation
import CoreGraphics
import ImageIO

let url = URL(fileURLWithPath: CommandLine.arguments[1])
let side = 1024
guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let icon = CGImageSourceCreateImageAtIndex(source, 0, nil),
      icon.width == side, icon.height == side,
      let rgb = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8,
                              bytesPerRow: 0, space: rgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
else { fatalError("Ícone de 1.024 px ausente ou inválido.") }
let bounds = CGRect(x: 0, y: 0, width: side, height: side)
context.setFillColor(gray: 1, alpha: 1)
context.fill(bounds)
context.draw(icon, in: bounds)
let data = NSMutableData()
guard let output = CGImageDestinationCreateWithData(data as CFMutableData, "public.png" as CFString, 1, nil),
      let image = context.makeImage() else { fatalError("Falha ao converter o ícone.") }
CGImageDestinationAddImage(output, image, nil)
guard CGImageDestinationFinalize(output) else { fatalError("Falha ao gravar o PNG.") }
try (data as Data).write(to: url, options: .atomic)
