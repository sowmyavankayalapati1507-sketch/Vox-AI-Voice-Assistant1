
document.addEventListener("DOMContentLoaded", initializeApp);

function initializeApp() {

    // =====================================
    // 1. HTML ELEMENTS
    // =====================================

    const micButton = document.getElementById("micButton");
    const statusText = document.getElementById("statusText");
    const instruction = document.getElementById("instruction");
    const waveform = document.getElementById("waveform");
    const conversation = document.getElementById("conversation");
    const audioPlayer = document.getElementById("audioPlayer");
    const newChatButton = document.getElementById("newChatButton");
    const historyList = document.getElementById("historyList");
    const welcomeSection = document.getElementById("welcomeSection");

    const requiredElements = {
        micButton,
        statusText,
        instruction,
        waveform,
        conversation,
        audioPlayer,
        newChatButton,
        historyList,
        welcomeSection
    };

    const missing = Object.entries(requiredElements)
        .filter(([key, value]) => !value)
        .map(([key]) => key);

    if (missing.length > 0) {
        console.error("Missing HTML elements:", missing);
        return;
    }

    // =====================================
    // 2. APPLICATION VARIABLES
    // =====================================

    let mediaRecorder = null;
    let audioChunks = [];

    let isRecording = false;
    let isProcessing = false;

    let currentStream = null;

    let chatHistory = [];
    let conversations = [];

    let currentChatId = Date.now();

    // =====================================
    // 3. STATUS MANAGEMENT
    // =====================================

    function updateStatus(message, active = false) {

        statusText.textContent = message;

        waveform.classList.toggle("active", active);
    }

    // =====================================
    // 4. TRANSCRIPT DISPLAY
    // =====================================

    function addMessage(role, text) {

        const emptyMessage = document.getElementById("emptyMessage");

        if (emptyMessage) {
            emptyMessage.remove();
        }

        const messageBox = document.createElement("div");

        messageBox.className =
            role === "user"
                ? "message user-message"
                : "message ai-message";

        const label = document.createElement("div");

        label.className = "message-label";

        label.textContent =
            role === "user" ? "YOU" : "VOX AI";

        const content = document.createElement("div");

        content.className = "message-content";

        content.textContent = text;

        messageBox.appendChild(label);
        messageBox.appendChild(content);

        conversation.appendChild(messageBox);

        conversation.scrollTop = conversation.scrollHeight;
    }

    // =====================================
    // 5. CONVERSATION HISTORY
    // =====================================

    function updateHistory() {

        historyList.innerHTML = "";

        if (conversations.length === 0) {

            const empty = document.createElement("p");

            empty.className = "history-empty";

            empty.textContent = "Your conversations appear here.";

            historyList.appendChild(empty);

            return;
        }

        conversations.forEach((chat, index) => {

            const item = document.createElement("div");

            item.className = "history-item";

            item.textContent = "● " + chat.title;

            item.addEventListener("click", () => {
                loadConversation(index);
            });

            historyList.appendChild(item);
        });
    }

    // =====================================
    // 6. SAVE CONVERSATION
    // =====================================

    function saveConversation() {

        if (chatHistory.length === 0) return;

        const firstMessage = chatHistory.find(
            item => item.role === "user"
        );

        if (!firstMessage) return;

        const existing = conversations.findIndex(
            chat => chat.id === currentChatId
        );

        const chat = {
            id: currentChatId,
            title: firstMessage.content.substring(0, 35),
            messages: [...chatHistory]
        };

        if (existing >= 0) {
            conversations[existing] = chat;
        } else {
            conversations.unshift(chat);
        }

        updateHistory();
    }

    // =====================================
    // 7. LOAD CONVERSATION
    // =====================================

    function loadConversation(index) {

        const selected = conversations[index];

        if (!selected || isRecording || isProcessing) return;

        chatHistory = [...selected.messages];

        currentChatId = selected.id;

        conversation.innerHTML = "";

        chatHistory.forEach(message => {
            addMessage(message.role, message.content);
        });

        welcomeSection.style.display = "none";

        audioPlayer.pause();
        audioPlayer.removeAttribute("src");
        audioPlayer.load();

        updateStatus("Conversation loaded");

        instruction.textContent =
            "Click microphone to continue speaking.";
    }

    // =====================================
    // 8. START MICROPHONE RECORDING
    // =====================================

    async function startRecording() {

        if (isProcessing || isRecording) return;

        try {

            if (!navigator.mediaDevices?.getUserMedia) {

                throw new Error(
                    "Microphone access is unavailable. Open the app using localhost."
                );
            }

            if (typeof MediaRecorder === "undefined") {

                throw new Error(
                    "Your browser does not support audio recording."
                );
            }

            // Request microphone permission

            currentStream = await navigator.mediaDevices.getUserMedia({

                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }

            });

            audioChunks = [];

            // Supported audio formats

            const supportedTypes = [
                "audio/webm;codecs=opus",
                "audio/webm",
                "audio/ogg;codecs=opus",
                "audio/mp4"
            ];

            const mimeType = supportedTypes.find(type =>
                MediaRecorder.isTypeSupported(type)
            );

            // Initialize MediaRecorder

            mediaRecorder = mimeType
                ? new MediaRecorder(currentStream, {
                    mimeType: mimeType
                })
                : new MediaRecorder(currentStream);

            // Collect recorded audio

            mediaRecorder.ondataavailable = (event) => {

                if (event.data && event.data.size > 0) {
                    audioChunks.push(event.data);
                }
            };

            // Recording error

            mediaRecorder.onerror = (event) => {

                console.error(
                    "Recording error:",
                    event.error
                );

                updateStatus("Recording failed");
            };

            // Recording completed

            mediaRecorder.onstop = async () => {

                const audioBlob = new Blob(audioChunks, {
                    type: mediaRecorder.mimeType || "audio/webm"
                });

                if (currentStream) {

                    currentStream.getTracks().forEach(track => {
                        track.stop();
                    });

                    currentStream = null;
                }

                isRecording = false;

                micButton.textContent = "🎙";

                await processAudio(audioBlob);
            };

            // Start recording

            mediaRecorder.start(250);

            isRecording = true;

            micButton.textContent = "⏹";

            updateStatus("Listening...", true);

            instruction.textContent =
                "Speak naturally. Click again to stop recording.";

            console.log("Microphone recording started.");

        } catch (error) {

            console.error("Microphone error:", error);

            if (currentStream) {

                currentStream.getTracks().forEach(track => {
                    track.stop();
                });

                currentStream = null;
            }

            isRecording = false;

            micButton.textContent = "🎙";

            updateStatus("Microphone unavailable");

            instruction.textContent = error.message;

            alert(error.message);
        }
    }

    // =====================================
    // 9. STOP MICROPHONE RECORDING
    // =====================================

    function stopRecording() {

        if (!mediaRecorder || mediaRecorder.state !== "recording") {
            return;
        }

        updateStatus("Processing your voice...", true);

        instruction.textContent =
            "Please wait while Vox AI processes your speech.";

        mediaRecorder.stop();

        isRecording = false;

        micButton.textContent = "🎙";

        console.log("Recording stopped.");
    }

    // =====================================
    // 10. AUDIO FORMAT DETECTION
    // =====================================

    function getAudioExtension(audioBlob) {

        const mimeType = audioBlob.type.toLowerCase();

        if (mimeType.includes("mp4")) {
            return "m4a";
        }

        if (mimeType.includes("ogg")) {
            return "ogg";
        }

        if (mimeType.includes("wav")) {
            return "wav";
        }

        return "webm";
    }

    // =====================================
    // 11. SEND AUDIO TO FLASK API
    // =====================================

    async function processAudio(audioBlob) {

        isProcessing = true;

        micButton.disabled = true;

        try {

            if (!audioBlob || audioBlob.size === 0) {

                throw new Error(
                    "No audio recorded. Please try again."
                );
            }

            const formData = new FormData();

            const extension = getAudioExtension(audioBlob);

            formData.append(
                "audio",
                audioBlob,
                `recording.${extension}`
            );

            formData.append(
                "history",
                JSON.stringify(chatHistory)
            );

            updateStatus("Sending audio to Vox AI...", true);

            // Send request to Flask backend

            const response = await fetch("/api/voice", {

                method: "POST",

                body: formData

            });

            let data;

            try {
                data = await response.json();
            } catch {
                throw new Error(
                    "Invalid server response. Check Flask terminal."
                );
            }

            if (!response.ok || !data.success) {

                throw new Error(
                    data.error || "Unable to process your voice."
                );
            }

            // =====================================
            // 12. DISPLAY USER TRANSCRIPT
            // =====================================

            addMessage("user", data.user_text);

            chatHistory.push({

                role: "user",

                content: data.user_text

            });

            // =====================================
            // 13. DISPLAY AI RESPONSE
            // =====================================

            addMessage("assistant", data.bot_reply);

            chatHistory.push({

                role: "assistant",

                content: data.bot_reply

            });

            // Save conversation

            saveConversation();

            welcomeSection.style.display = "none";

            // =====================================
            // 14. PLAY AI GENERATED AUDIO
            // =====================================

            if (data.audio_url) {

                audioPlayer.pause();

                audioPlayer.src =
                    data.audio_url +
                    "?t=" + Date.now();

                audioPlayer.load();

                updateStatus("Vox AI is responding");

                instruction.textContent =
                    "Playing AI voice response...";

                try {

                    await audioPlayer.play();

                } catch (playError) {

                    console.warn(
                        "Audio playback error:",
                        playError
                    );

                    updateStatus("Response ready");

                    instruction.textContent =
                        "Click the audio player to hear Vox AI.";
                }

            } else {

                updateStatus("Ready to listen");

                instruction.textContent =
                    "Click microphone to speak again.";
            }

        } catch (error) {

            console.error(
                "Voice processing error:",
                error
            );

            updateStatus("Unable to process voice");

            instruction.textContent = error.message;

            alert(error.message);

        } finally {

            isProcessing = false;

            micButton.disabled = false;

            micButton.textContent = "🎙";

            waveform.classList.remove("active");

            if (
                statusText.textContent ===
                "Processing your voice..."
            ) {
                updateStatus("Ready to listen");
            }
        }
    }

    // =====================================
    // 15. AUDIO PLAYER EVENTS
    // =====================================

    audioPlayer.addEventListener("ended", () => {

        updateStatus("Ready to listen");

        instruction.textContent =
            "Click microphone to speak again.";
    });

    audioPlayer.addEventListener("error", () => {

        if (audioPlayer.currentSrc) {

            console.error(
                "Unable to play generated audio."
            );

            instruction.textContent =
                "Audio playback failed. Check the audio file and server.";
        }
    });

    // =====================================
    // 16. MICROPHONE BUTTON
    // =====================================

    micButton.addEventListener("click", () => {

        if (isProcessing) return;

        if (isRecording) {

            stopRecording();

        } else {

            startRecording();

        }
    });

    // =====================================
    // 17. NEW CHAT BUTTON
    // =====================================

    newChatButton.addEventListener("click", () => {

        if (isRecording) {
            stopRecording();
            return;
        }

        if (isProcessing) return;

        chatHistory = [];

        currentChatId = Date.now();

        conversation.innerHTML = `
            <div id="emptyMessage" class="empty-message">
                <div class="empty-icon">✦</div>
                <h3>No conversation yet</h3>
                <p>Start speaking to see your transcript here.</p>
            </div>
        `;

        welcomeSection.style.display = "block";

        audioPlayer.pause();

        audioPlayer.removeAttribute("src");

        audioPlayer.load();

        updateStatus("Ready to listen");

        instruction.textContent =
            "Click microphone to start speaking.";

    });

    // =====================================
    // 18. INITIALIZE APPLICATION
    // =====================================

    updateHistory();

    updateStatus("Ready to listen");

    instruction.textContent =
        "Click microphone to start speaking.";

    console.log(
        "Vox AI initialized successfully."
    );

}
