## Hearing your book

Reading your own words aloud is one of the best ways to find what is wrong with them. Lekhani can do it for you, using a speech server that **you** run on your computer or elsewhere, such as the Kokoro server. It is off until you turn it on, because it needs something you set up.

## Turning it on

1. Choose **⋯ → Read aloud settings…** in the sidebar, or press **Listen** the first time.
2. The dialog says where your text will go. Enter the server's address (the default is `http://127.0.0.1:8000`), then choose a voice and a speed.
3. A server on your own computer keeps the text there. Any other server must use `https`, so your words are not sent in the open.

The server needs `GET /voices` and `POST /tts` with `{"text": …, "voice": …}`, and replies with WAV audio.

## Listening

Select some text, right-click and choose **Read aloud**, or press **Listen** in the toolbar to read the selection, or everything from the cursor to the end of the chapter. A bar shows the sentence being read, with buttons for previous, pause, next and stop, and a choice of speed. The sentence is highlighted in the text, in the editor and in the preview.

Text goes to the server a sentence at a time, two sentences ahead of the one playing. Markdown marks, pictures, code and scene breaks are not read.

## Saving audio

**⋯ → Save chapter as audio…** in a chapter's menu, or right-click selected text and choose **Save audio…**, speaks the text and saves it as one WAV file. It tells you how much will be sent, asks first, and shows progress with a **Cancel** button. A file that failed or was cancelled is deleted.

## On Linux

The web view plays sound through GStreamer. The AppImage carries what it needs. For the `.deb` and `.rpm`, install `gstreamer1.0-plugins-good` (Debian, Ubuntu) or `gst-plugins-good` and `gst-plugins-base` (Arch, Fedora). If they are missing, **Listen** says so instead of starting.
