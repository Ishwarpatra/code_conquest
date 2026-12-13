# Voiceover scripts

`project.txt` and `aws.txt` are the spoken lines for the two videos, written for the free-voiceover tool
(Kokoro, English). Numbers and acronyms are spelled the way they should sound ("S three", "A P I"), `/` and `//`
are breaths and pauses, and `*word*` is stress. Do not edit them into normal spelling, or the voice will mangle them.
Blank lines separate sections of the video.

You can also read the same content yourself: [../video-narration.md](../video-narration.md). A real voice is
more natural than any free voice, so use that if you are comfortable. These files are for the case where you
would rather have a generated voice, or want a clean second take.

## Order of work (so the voice matches what is on screen)

1. Record the screen **silently** with OBS, doing the clicks from [../video-scripts.md](../video-scripts.md).
2. Watch the recording and write down the time each line should start. Add `{at=12.5}` (seconds) at the start of
   a line to pin it. Lines without `at` follow the previous one.
3. Generate the voice, then lay it under the video:

```powershell
python scripts/voiceover.py say --lang en --voice am_michael --delivery explainer docs/voiceover/project.txt -o project_vo.wav
ffmpeg -i project_screen.mp4 -i project_vo.wav -c:v copy -c:a aac -shortest project_final.mp4
```

(`scripts/voiceover.py` is inside the free-voiceover skill's folder.) It also writes an `.srt` caption file;
upload it with the video as subtitles.

Say in the video description that the voice is synthetic.
