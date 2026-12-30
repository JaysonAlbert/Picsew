# Web scroll continuity on paused recordings

Two local HEVC recordings of the same conversation scroll at different speeds with
pauses, translucent bars and a floating button. The web output should preserve
the text once, in order, without inserting controls between paragraphs.

Use the real Chrome upload, processing and preview flow to compare both results
against the source. Keep originals and screenshots local, add both cases to
the mandatory video suite before every commit and merge. Diagnose the
first divergence before changing TypeScript. Cover the failing behavior with a
focused automated check, then run existing video, unit, lint and build checks.
Native iOS is out of scope.

## Failure and recovery rule

The outside-motion filter kept 2/5 and 1/5 candidates. The first direct
first-to-last match scored 0.134. Neither recording had a detected overlay.
Every adjacent body match scored above 0.91. Independent full-resolution
tracking of a central text band at quarter-second intervals measured net
travel of 3296 and 3256 pixels. The old heights were 2991 and 2622.

Allow a filtered interior gap to use the existing confident bridge even
without a detected control. If the filter removed the end, validate the
whole trailing chain from the last retained frame before extending. Require
textured templates, forward movement and high correlation for every link.
Preserve direct matches that agree with the bridge. Keep matching and
assembly at full output resolution. Do not lower the outside-motion threshold.

Check output height and compare consecutive source text bands at known
positions, including the last screen. Test the algorithm with synthetic
motion outside the document and an unrelated final frame. Compare prior
recordings with their previous outputs.

## Extended scope and video gate

Two legacy frame-count checks failed on the unmodified base. The largest
connected component covered only part of a text page in demo.MP4. In
demo2.mp4 fast scrolls moved the center template outside the search area.
The selector ignored those steps and chose pairs farther apart than the
stitcher could match. Similar gaps affect the other retained samples.

Extend a fragmented motion region across adjacent rows with substantial
motion. Retry weak center matches using a lower strip. Split keyframe gaps
before they exceed the available overlap, handle a short end bounce and
check narrower overlaps for a single large step. Keep the last clean screen
when a recording ends with a system overlay. Test with synthetic fast motion.

Use document extent and image evidence as the acceptance criteria. Frame
counts alone cannot prove continuity. Independently track a central band
through consecutive original frames at source frame rate. Measured travel
in pixels is 2382 for demo, 5641 for demo1, 10869 for demo2, 4946 before
the system overlay for demo3, 28085 for demo4, 9405 for demo5 and 863
for test-video. Compare final dimensions and original content with the
fresh browser results. Include both added clips and the existing arrow case.

Require the full retained recording suite, public MP4/WebM document tests
and orientation fixture before committing and before merge. A skipped,
missing or failing case blocks delivery. Share ignored recordings from the
main checkout with linked worktrees. Never upload private fixtures or images.

## Measured output checks

| File           | Original Web height on this Mac | Required Web height |
| -------------- | ------------------------------: | ------------------: |
| demo.MP4       |                            2622 |                5004 |
| demo1.mp4      |                            4151 |                6601 |
| demo2.mp4      |                            3469 |               11842 |
| demo3.mp4      |                            6407 |                7568 |
| demo4.mp4      |                           26298 |               30707 |
| demo5.mp4      |                           10871 |               12027 |
| test-video.mp4 |                            1022 |                1885 |
| Floating arrow |                            8108 |                8108 |
| 08-26-48       |                            2991 |                5918 |
| 08-28-04       |                            2622 |                5878 |

For the two 944-pixel desktop clips, summing rounded frame-to-frame motion
differs from measuring longer overlaps. Independent lower-band tracking at
300–380 pixel intervals yielded travel of 5656–5659 and 10896–10903.
Checked source patches at four vertical positions every tenth frame against
the output. The final travel of 5657 and 10898 agrees with these measurements.
Pin exact verified sizes and check source landmarks within two rows for
these two clips. Keep exact offsets for the two newly supplied recordings.
The counts in the diagnostics tests reflect the extra intermediate frames
needed for continuous overlap. Frame counts remain secondary to image checks.

The right-edge scroll indicator can still appear in multiple segments.
Large jumps with no usable overlap and persistent occlusions remain limitations.
The gate covers the Web implementation. Public CI does not receive the private
originals or images. Rerun the gate locally on the proposed merge tree.

## WebKit first-frame readiness

The first full gate blocked a commit on all five WebKit document cases.
A repeated instrumented run of the same MP4 showed a fully transparent
canvas on the first seek and 100% outside change on failure. Successful
runs had alpha 255 and 0% change. Wait briefly and redraw if a seek yields
an empty canvas. Retry at the same timestamp, with a bounded failure
instead of treating missing video data as a document. Check alpha so real
black frames remain valid. Exercise the transient failure in an automated
test and repeat WebKit decode tests before rerunning the complete gate.
