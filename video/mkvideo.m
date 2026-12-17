// Walkthrough video assembler: stills + narration audio + captions -> H.264/AAC .mp4 and a WebVTT caption file. No install: Objective-C on macOS's own frameworks.
// Build (the newest SDK here is newer than this Mac's linker, so name the 26.5 one):
//   clang -isysroot /Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk -fobjc-arc -framework AVFoundation -framework CoreMedia -framework CoreVideo \
//         -framework CoreGraphics -framework CoreText -framework ImageIO -framework Foundation video/mkvideo.m -o video/mkvideo
// Run:   video/mkvideo plan.json out.mp4        (writes out.mp4 and out.vtt)
// plan.json: {"width":1280,"height":720,"pad":0.5,"badge":"Narration: AI voice  |  Sample project, made-up data",
//             "shots":[{"image":"/abs/a.png","audio":"/abs/a.wav","caption":"What the narrator says.","min_seconds":2}]}
// Each shot lasts as long as its audio plus "pad" seconds (at least min_seconds); the caption is on screen for the same time. Sample project, made-up data.
#import <AVFoundation/AVFoundation.h>
#import <CoreText/CoreText.h>
#import <ImageIO/ImageIO.h>

static void die(NSString *m) { fprintf(stderr, "error: %s\n", m.UTF8String); exit(1); }

static void drawText(CGContextRef c, NSString *text, CGRect box, CGFloat size, BOOL bar) {
  CTFontRef font = CTFontCreateWithName(CFSTR("Helvetica Neue"), size, NULL);
  NSDictionary *attrs = @{ (id)kCTFontAttributeName: (__bridge id)font, (id)kCTForegroundColorFromContextAttributeName: @YES };
  NSAttributedString *s = [[NSAttributedString alloc] initWithString:text attributes:attrs];
  CTFramesetterRef fs = CTFramesetterCreateWithAttributedString((__bridge CFAttributedStringRef)s);
  CGSize fit = CTFramesetterSuggestFrameSizeWithConstraints(fs, CFRangeMake(0, 0), NULL, CGSizeMake(box.size.width - 40, CGFLOAT_MAX), NULL);
  CGRect r = CGRectMake(box.origin.x, box.origin.y, box.size.width, fit.height + 24);
  if (bar) { CGContextSetRGBFillColor(c, 0, 0, 0, 0.72); CGContextFillRect(c, r); }
  CGContextSetRGBFillColor(c, 1, 1, 1, 1);
  CGPathRef path = CGPathCreateWithRect(CGRectMake(r.origin.x + 20, r.origin.y + 12, box.size.width - 40, fit.height), NULL);
  CTFrameRef frame = CTFramesetterCreateFrame(fs, CFRangeMake(0, 0), path, NULL);
  CTFrameDraw(frame, c);
  CFRelease(frame); CFRelease(path); CFRelease(fs); CFRelease(font);
}

static CVPixelBufferRef frameFor(NSString *imagePath, NSString *caption, NSString *badge, int W, int H) {
  CVPixelBufferRef pb = NULL;
  CVPixelBufferCreate(NULL, W, H, kCVPixelFormatType_32BGRA, (__bridge CFDictionaryRef)@{ (id)kCVPixelBufferCGBitmapContextCompatibilityKey: @YES }, &pb);
  CVPixelBufferLockBaseAddress(pb, 0);
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  CGContextRef c = CGBitmapContextCreate(CVPixelBufferGetBaseAddress(pb), W, H, 8, CVPixelBufferGetBytesPerRow(pb), cs, kCGImageAlphaPremultipliedFirst | kCGBitmapByteOrder32Little);
  CGContextSetRGBFillColor(c, 0.08, 0.09, 0.11, 1); CGContextFillRect(c, CGRectMake(0, 0, W, H));
  CGImageSourceRef src = CGImageSourceCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:imagePath], NULL);
  if (!src) die([@"cannot read image " stringByAppendingString:imagePath]);
  CGImageRef img = CGImageSourceCreateImageAtIndex(src, 0, NULL);
  CGFloat top = 44, bottom = 150, availH = H - top - bottom, iw = CGImageGetWidth(img), ih = CGImageGetHeight(img);
  CGFloat s = MIN(W / iw, availH / ih);
  CGContextDrawImage(c, CGRectMake((W - iw * s) / 2, bottom + (availH - ih * s) / 2, iw * s, ih * s), img);
  drawText(c, badge, CGRectMake(0, H - 36, W, 36), 15, YES);
  if (caption.length) drawText(c, caption, CGRectMake(0, 24, W, 110), 26, YES);
  CGImageRelease(img); CFRelease(src); CGContextRelease(c); CGColorSpaceRelease(cs);
  CVPixelBufferUnlockBaseAddress(pb, 0);
  return pb;
}

static NSString *vttTime(double t) { int h = t / 3600, m = ((int)t % 3600) / 60; double s = t - h * 3600 - m * 60; return [NSString stringWithFormat:@"%02d:%02d:%06.3f", h, m, s]; }

int main(int argc, char **argv) {
  @autoreleasepool {
    if (argc < 3) die(@"usage: mkvideo plan.json out.mp4");
    NSDictionary *plan = [NSJSONSerialization JSONObjectWithData:[NSData dataWithContentsOfFile:@(argv[1])] options:0 error:nil];
    if (!plan) die(@"cannot read plan.json");
    int W = [plan[@"width"] intValue] ?: 1280, H = [plan[@"height"] intValue] ?: 720;
    double pad = plan[@"pad"] ? [plan[@"pad"] doubleValue] : 0.5;
    NSString *badge = plan[@"badge"] ?: @"Narration: AI voice  |  Sample project, made-up data";
    NSString *out = @(argv[2]), *tmp = [out stringByAppendingString:@".video.mov"], *vtt = [[out stringByDeletingPathExtension] stringByAppendingString:@".vtt"];
    NSFileManager *fm = NSFileManager.defaultManager; [fm removeItemAtPath:out error:nil]; [fm removeItemAtPath:tmp error:nil];

    AVAssetWriter *wr = [AVAssetWriter assetWriterWithURL:[NSURL fileURLWithPath:tmp] fileType:AVFileTypeQuickTimeMovie error:nil];
    AVAssetWriterInput *in = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:@{ AVVideoCodecKey: AVVideoCodecTypeH264, AVVideoWidthKey: @(W), AVVideoHeightKey: @(H) }];
    AVAssetWriterInputPixelBufferAdaptor *ad = [AVAssetWriterInputPixelBufferAdaptor assetWriterInputPixelBufferAdaptorWithAssetWriterInput:in sourcePixelBufferAttributes:@{ (id)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_32BGRA), (id)kCVPixelBufferWidthKey: @(W), (id)kCVPixelBufferHeightKey: @(H) }];
    [wr addInput:in]; [wr startWriting]; [wr startSessionAtSourceTime:kCMTimeZero];

    AVMutableComposition *comp = [AVMutableComposition composition];
    AVMutableCompositionTrack *aTrack = [comp addMutableTrackWithMediaType:AVMediaTypeAudio preferredTrackID:kCMPersistentTrackID_Invalid];
    NSMutableString *vttText = [NSMutableString stringWithString:@"WEBVTT\n\n"];
    double t = 0; int n = 0;
    for (NSDictionary *shot in plan[@"shots"]) {
      AVURLAsset *au = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:shot[@"audio"]] options:nil];
      double ad_s = CMTimeGetSeconds(au.duration);
      if (!(ad_s > 0)) die([@"no audio in " stringByAppendingString:shot[@"audio"]]);
      double len = MAX(ad_s + pad, [shot[@"min_seconds"] doubleValue]);
      AVAssetTrack *src = [au tracksWithMediaType:AVMediaTypeAudio].firstObject;
      NSError *e = nil;
      [aTrack insertTimeRange:CMTimeRangeMake(kCMTimeZero, au.duration) ofTrack:src atTime:CMTimeMakeWithSeconds(t, 600) error:&e];
      if (e) die(e.localizedDescription);
      CVPixelBufferRef pb = frameFor(shot[@"image"], shot[@"caption"], badge, W, H);
      // a frame every second keeps seeking and thumbnails honest in every player
      for (double f = 0; f < len - 0.001; f += 1.0) {
        while (!in.readyForMoreMediaData) [NSThread sleepForTimeInterval:0.005];
        if (![ad appendPixelBuffer:pb withPresentationTime:CMTimeMakeWithSeconds(t + f, 600)]) die(@"append failed");
      }
      CVPixelBufferRelease(pb);
      if ([shot[@"caption"] length]) [vttText appendFormat:@"%d\n%@ --> %@\n%@\n\n", ++n, vttTime(t), vttTime(t + len), shot[@"caption"]];
      t += len;
    }
    [in markAsFinished]; [wr endSessionAtSourceTime:CMTimeMakeWithSeconds(t, 600)];
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    [wr finishWritingWithCompletionHandler:^{ dispatch_semaphore_signal(sem); }]; dispatch_semaphore_wait(sem, DISPATCH_TIME_FOREVER);
    if (wr.status != AVAssetWriterStatusCompleted) die([@"video write failed: " stringByAppendingString:wr.error.localizedDescription ?: @"?"]);

    AVURLAsset *vid = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:tmp] options:nil];
    AVMutableCompositionTrack *vTrack = [comp addMutableTrackWithMediaType:AVMediaTypeVideo preferredTrackID:kCMPersistentTrackID_Invalid];
    [vTrack insertTimeRange:CMTimeRangeMake(kCMTimeZero, vid.duration) ofTrack:[vid tracksWithMediaType:AVMediaTypeVideo].firstObject atTime:kCMTimeZero error:nil];
    AVAssetExportSession *ex = [AVAssetExportSession exportSessionWithAsset:comp presetName:AVAssetExportPresetHighestQuality];
    ex.outputURL = [NSURL fileURLWithPath:out]; ex.outputFileType = AVFileTypeMPEG4;
    dispatch_semaphore_t s2 = dispatch_semaphore_create(0);
    [ex exportAsynchronouslyWithCompletionHandler:^{ dispatch_semaphore_signal(s2); }]; dispatch_semaphore_wait(s2, DISPATCH_TIME_FOREVER);
    if (ex.status != AVAssetExportSessionStatusCompleted) die([@"export failed: " stringByAppendingString:ex.error.localizedDescription ?: @"?"]);
    [fm removeItemAtPath:tmp error:nil];
    [vttText writeToFile:vtt atomically:YES encoding:NSUTF8StringEncoding error:nil];
    printf("ok %.1f s -> %s and %s\n", t, argv[2], vtt.UTF8String);
  }
  return 0;
}
