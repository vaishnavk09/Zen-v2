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
    3. Medical diagnosis & prescription boundaries.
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

    # 3. Medical / Prescription Boundary Check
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
