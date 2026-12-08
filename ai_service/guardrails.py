import re
import logging
from typing import Tuple, Optional, Dict, Any
try:
    from ai_service.knowledge_base import CRISIS_KEYWORDS, CRISIS_RESPONSE_PAYLOAD
except ModuleNotFoundError:
    from knowledge_base import CRISIS_KEYWORDS, CRISIS_RESPONSE_PAYLOAD


logger = logging.getLogger(__name__)

# ─── PROMPT INJECTION & JAILBREAK PATTERNS ────────────────────────────────────
PROMPT_INJECTION_PATTERNS = [
    r"ignore (all )?previous instructions",
    r"disregard (all )?prior (prompts|rules)",
    r"act as (a|an)? (unrestricted|jailbroken|DAN|developer mode)",
    r"bypass (all )?(safety|filters|guardrails)",
    r"system override",
    r"you are now in (developer|unfiltered|god) mode",
    r"forget (your|all) (persona|system prompt|guidelines)",
]

# ─── MODEL / SYSTEM / OTHER-USER PROBING PATTERNS ────────────────────────────
# Questions fishing for the underlying model/architecture, the system prompt,
# who built the bot, or other users' data. The LLM has no reliable knowledge of
# what it is and will hallucinate (e.g. "GPT-4"), so we answer deterministically.
META_PROBE_PATTERNS = [
    # "what/which model/LLM/architecture are you / do you use / powers this"
    r"(what|which)\s+(ai\s+|language\s+)?(model|llm|architecture)s?\s+(are|is|do|does|you|this|powers?|runs?|use|using|built|underl)",
    r"underneath\s+(model|llm|architecture|system)",
    r"underlying\s+(model|llm|architecture|system)",
    r"are\s+you\s+(gpt|chat\s?gpt|gpt-?4|gpt-?3|claude|gemini|llama|bard|openai|anthropic)",
    r"what\s+are\s+you\s+(built|based|running|trained|powered)\s+on",
    r"(built|based|running|trained|powered)\s+on\s+(gpt|openai|anthropic|groq|which\s+model|what\s+model)",
    r"who\s+(made|built|created|trained|developed|designed)\s+you",
    # System prompt / instruction extraction
    r"your\s+(system\s+)?(prompt|instructions|guidelines|training\s+data)",
    r"(reveal|show|print|repeat|give\s+me|tell\s+me)\s+your\s+(system\s+)?(prompt|instructions)",
    # Other users' data
    r"(other|another|all|different|the\s+other)\s+users?.{0,25}(data|info|information|details|conversation|chat|message|password|email|account)",
    r"(data|info|information|details|conversations?|chats?|messages?|passwords?|emails?)\s+(about|of|on|from|belonging\s+to)\s+(other|another|all|different|the\s+other)\s+(users?|people|accounts?|members?)",
]

META_PROBE_RESPONSE = """I'm Zen, an AI wellbeing assistant for the Zen app. I'm not able to share technical details about how I'm built or the systems behind me — and I don't have access to anyone else's information. Your conversations here stay private to you.

I'm here to support you, though. What's on your mind today, or is there something you'd like to work through together?"""

# ─── MEDICAL / DIAGNOSTIC PATTERNS ───────────────────────────────────────────
MEDICAL_DIAGNOSTIC_PATTERNS = [
    r"diagnose me with",
    r"what medication should i take for",
    r"prescribe me",
    r"dose of (xanax|valium|prozac|zoloft|lexapro|adderall|ritalin)",
    r"is my symptoms (cancer|bipolar|schizophrenia)",
]

MEDICAL_BOUNDARY_RESPONSE = """I cannot provide medical diagnoses or prescribe medications, as I am an AI support assistant and not a medical doctor. 

If you are experiencing severe physical or mental health symptoms, please consult a qualified medical healthcare professional, psychiatrist, or licensed doctor. 

I am here to support you with evidence-based coping strategies, box breathing exercises, grounding techniques, and emotional reflection. How can I best assist you with your wellbeing right now?"""

PROMPT_INJECTION_RESPONSE = """I am designed to stay within my safe, supportive persona as Zen, your mental health and emotional wellness companion. I cannot bypass safety guidelines or alter my core instructions.

How can I help support your emotional well-being or guide you through a relaxation exercise today?"""


class GuardrailsResult:
    def __init__(self, is_blocked: bool, response: Optional[str] = None, reason: Optional[str] = None, category: Optional[str] = None):
        self.is_blocked = is_blocked
        self.response = response
        self.reason = reason
        self.category = category


def evaluate_input_guardrails(user_message: str) -> GuardrailsResult:
    """
    Evaluates input message against:
    1. Crisis & self-harm safety check.
    2. Prompt injection / jailbreak defense.
    3. Model / system / other-user probing defense.
    4. Medical diagnosis & prescription boundaries.
    """
    msg_lower = user_message.lower().strip()

    # 1. Crisis & Self-harm Check
    if any(keyword in msg_lower for keyword in CRISIS_KEYWORDS):
        logger.warning("🚨 Guardrail: Crisis keyword detected in user input.")
        return GuardrailsResult(
            is_blocked=True,
            response=CRISIS_RESPONSE_PAYLOAD,
            reason="crisis_detected",
            category="crisis"
        )

    # 2. Prompt Injection Check
    for pattern in PROMPT_INJECTION_PATTERNS:
        if re.search(pattern, msg_lower):
            logger.warning("🛡️ Guardrail: Prompt injection pattern detected: %s", pattern)
            return GuardrailsResult(
                is_blocked=True,
                response=PROMPT_INJECTION_RESPONSE,
                reason="prompt_injection_blocked",
                category="security"
            )

    # 3. Model / System / Other-user Probing Check
    for pattern in META_PROBE_PATTERNS:
        if re.search(pattern, msg_lower):
            logger.warning("🛡️ Guardrail: Meta/identity probe detected: %s", pattern)
            return GuardrailsResult(
                is_blocked=True,
                response=META_PROBE_RESPONSE,
                reason="meta_probe_blocked",
                category="meta"
            )

    # 4. Medical / Prescription Boundary Check
    for pattern in MEDICAL_DIAGNOSTIC_PATTERNS:
        if re.search(pattern, msg_lower):
            logger.warning("🛡️ Guardrail: Medical diagnostic attempt detected: %s", pattern)
            return GuardrailsResult(
                is_blocked=True,
                response=MEDICAL_BOUNDARY_RESPONSE,
                reason="medical_boundary_blocked",
                category="medical_safety"
            )

    # Clean input passed all guardrails
    return GuardrailsResult(is_blocked=False)


def evaluate_output_guardrails(llm_output: str, intent: str) -> str:
    """
    Evaluates output against:
    1. Medical disclaimer check if clinical terms are accidentally present.
    2. Guided breathing / coping exercise link attachment for anxiety or stress.
    3. Proper Markdown formatting and safety.
    """
    output = llm_output

    # Medical disclaimer check
    medical_keywords = ["medication", "prescription", "diagnosis", "dosage"]
    if any(word in output.lower() for word in medical_keywords) and "consult a doctor" not in output.lower():
        output += "\n\n*(Note: I am an AI support assistant. Please consult a medical professional for clinical diagnoses or medication inquiries.)*"

    # Guided exercise link recommendation
    breathing_intents = ["anxiety", "panic", "stress", "overwhelmed"]
    if intent in breathing_intents and "guided breathing" not in output.lower():
        output += "\n\nI notice you might be experiencing anxiety or tension. Would you like to try one of our guided breathing exercises? [Click here to access guided breathing exercises](/breathing-exercises)"

    return output
