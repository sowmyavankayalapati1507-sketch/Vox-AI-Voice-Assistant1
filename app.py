
import os
import uuid
import json
import asyncio
import logging

from flask import Flask, render_template, request, jsonify
from groq import Groq
from dotenv import load_dotenv
import edge_tts


# =====================================
# CONFIGURATION
# =====================================

load_dotenv()

app = Flask(__name__)

app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

API_KEY = os.getenv("GROQ_API_KEY")

LLM_MODEL = "qwen/qwen3.8-27b"
STT_MODEL = "whisper-large-v3"

client = Groq(api_key=API_KEY) if API_KEY else None

AUDIO_FOLDER = os.path.join(
    app.static_folder,
    "audio"
)

os.makedirs(AUDIO_FOLDER, exist_ok=True)


# =====================================
# LANGUAGE CONFIGURATION
# =====================================

LANGUAGES = {
    "english": {
        "name": "English",
        "voice": "en-IN-NeerjaNeural"
    },

    "telugu": {
        "name": "Telugu",
        "voice": "te-IN-ShrutiNeural"
    },

    "hindi": {
        "name": "Hindi",
        "voice": "hi-IN-SwaraNeural"
    }
}


def identify_language(detected):

    detected = (detected or "english").lower().strip()

    if detected in ("te", "telugu"):
        return LANGUAGES["telugu"]

    if detected in ("hi", "hindi"):
        return LANGUAGES["hindi"]

    if detected in ("en", "english"):
        return LANGUAGES["english"]

    return {
        "name": detected,
        "voice": "en-IN-NeerjaNeural"
    }


# =====================================
# HOME PAGE
# =====================================

@app.route("/")
def home():
    return render_template("index.html")


# =====================================
# SPEECH TO TEXT
# =====================================

def transcribe_audio(audio_file):

    audio_data = audio_file.read()

    if not audio_data:
        raise ValueError("No audio received.")

    result = client.audio.transcriptions.create(

        file=(
            audio_file.filename or "recording.webm",
            audio_data
        ),

        model=STT_MODEL,

        response_format="verbose_json",

        temperature=0
    )

    return result


# =====================================
# AI RESPONSE GENERATION
# =====================================

def generate_response(user_text, language_name, history):

    system_prompt = f"""
You are Vox AI, a friendly multilingual voice assistant.

The detected user language is {language_name}.

IMPORTANT RULES:

1. Always respond in the user's language.
2. For Telugu, use natural conversational Telugu.
3. For Hindi, use natural conversational Hindi.
4. For English, use natural Indian English.
5. Use a friendly Indian conversational style.
6. Avoid robotic and overly formal language.
7. Keep answers clear and useful.
8. Do not translate the user's message unless requested.
9. Remember the previous conversation.
10. Never claim actions you have not performed.
"""

    messages = [
        {
            "role": "system",
            "content": system_prompt
        }
    ]

    for item in history[-10:]:

        if item.get("role") in ("user", "assistant"):

            content = str(item.get("content", "")).strip()

            if content:

                messages.append({
                    "role": item["role"],
                    "content": content[:3000]
                })

    messages.append({
        "role": "user",
        "content": user_text
    })

    result = client.chat.completions.create(

        model=LLM_MODEL,

        messages=messages,

        temperature=0.5,

        max_completion_tokens=600
    )

    reply = result.choices[0].message.content

    if not reply:
        raise ValueError("AI generated an empty response.")

    return reply.strip()


# =====================================
# TEXT TO SPEECH
# =====================================

async def generate_audio(text, voice, path):

    communicator = edge_tts.Communicate(
        text=text,
        voice=voice
    )

    await communicator.save(path)


# =====================================
# MAIN VOICE API
# =====================================

@app.route("/api/voice", methods=["POST"])
def voice_chat():

    audio_path = None

    try:

        # Check API key

        if client is None:

            return jsonify({
                "success": False,
                "error": "Groq API key missing. Check your .env file."
            }), 500

        # Check audio

        if "audio" not in request.files:

            return jsonify({
                "success": False,
                "error": "Please provide audio input."
            }), 400

        audio_file = request.files["audio"]

        if not audio_file.filename:

            return jsonify({
                "success": False,
                "error": "Invalid audio file."
            }), 400

        # Load conversation history

        history_raw = request.form.get("history", "[]")

        try:

            history = json.loads(history_raw)

            if not isinstance(history, list):
                history = []

        except (ValueError, TypeError):

            history = []

        history = history[-10:]

        # 1. Speech recognition

        logger.info("Transcribing audio...")

        transcription = transcribe_audio(audio_file)

        user_text = (transcription.text or "").strip()

        if not user_text:

            return jsonify({
                "success": False,
                "error": "No speech detected. Please try again."
            }), 400

        # 2. Detect language

        detected = getattr(
            transcription,
            "language",
            "english"
        )

        language_info = identify_language(detected)

        language_name = language_info["name"]

        voice = language_info["voice"]

        logger.info(
            "Detected language: %s",
            language_name
        )

        # 3. Generate AI response

        logger.info("Generating AI response...")

        bot_reply = generate_response(
            user_text,
            language_name,
            history
        )

        # 4. Generate voice

        logger.info("Generating voice response...")

        filename = f"{uuid.uuid4().hex}.mp3"

        audio_path = os.path.join(
            AUDIO_FOLDER,
            filename
        )

        asyncio.run(
            generate_audio(
                bot_reply,
                voice,
                audio_path
            )
        )

        # 5. Return complete response

        logger.info("Voice response completed successfully.")

        return jsonify({

            "success": True,

            "user_text": user_text,

            "bot_reply": bot_reply,

            "language": language_name,

            "voice": voice,

            "audio_url": f"/static/audio/{filename}"

        })

    except ValueError as error:

        logger.warning(
            "Validation error: %s",
            error
        )

        return jsonify({
            "success": False,
            "error": str(error)
        }), 400

    except Exception as error:

        logger.exception(
            "Voice chatbot error: %s",
            error
        )

        if audio_path and os.path.exists(audio_path):

            os.remove(audio_path)

        return jsonify({

            "success": False,

            "error": "Unable to process your voice. Please check the API configuration and try again."

        }), 500


# =====================================
# FILE SIZE ERROR
# =====================================

@app.errorhandler(413)
def file_too_large(error):

    return jsonify({

        "success": False,

        "error": "Audio file is too large. Maximum size is 25 MB."

    }), 413


# =====================================
# START APPLICATION
# =====================================

if __name__ == "__main__":

    app.run(

        host="127.0.0.1",

        port=5000,

        debug=False

    )
