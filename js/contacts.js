// форма обратной связи: проверка полей и сообщение об успехе
const feedbackForm = document.getElementById("feedback-form");
const feedbackResult = document.getElementById("feedback-result");

const NAME_PATTERN = /^[А-Яа-яЁёA-Za-z\s-]{2,40}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkName(value) {
  if (!value) {
    return "Введите имя";
  }
  if (!NAME_PATTERN.test(value)) {
    return "Имя — от 2 до 40 букв, можно пробел и дефис";
  }
  return "";
}

function checkPhone(value) {
  if (!value) {
    return "Введите телефон, чтобы мы могли перезвонить";
  }
  // разрешаем скобки, пробелы и дефисы, щитаем только цифры
  const digits = value.replace(/\D/g, "");
  if (/[^\d\s()+-]/.test(value) || digits.length !== 11 || !/^[78]/.test(digits)) {
    return "Номер должен содержать 11 цифр и начинаться с +7 или 8";
  }
  return "";
}

function checkEmail(value) {
  if (value && !EMAIL_PATTERN.test(value)) {
    return "Проверьте адрес почты, например: name@mail.ru";
  }
  return "";
}

function checkTopic(value) {
  return value ? "" : "Выберите тему обращения";
}

function checkMessage(value) {
  if (value.length < 10) {
    return "Напишите хотя бы пару слов — не меньше 10 символов";
  }
  if (value.length > 1000) {
    return `Слишком длинное сообщение: ${value.length} из 1000 символов`;
  }
  return "";
}

function checkAgree(value, input) {
  return input.checked ? "" : "Без согласия мы не можем принять заявку";
}

function showSuccess(name, topic, phone) {
  feedbackResult.innerHTML = "";
  const notice = document.createElement("div");
  notice.className = "notice notice--success";
  const text = document.createElement("p");
  text.textContent = `Спасибо, ${name}! Заявку по теме «${topic}» получили, перезвоним на ${phone}.`;
  notice.appendChild(text);
  feedbackResult.appendChild(notice);
}

feedbackForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  feedbackResult.innerHTML = "";
  const isValid = validateFields({
    "feedback-name": checkName,
    "feedback-phone": checkPhone,
    "feedback-email": checkEmail,
    "feedback-topic": checkTopic,
    "feedback-message": checkMessage,
    "feedback-agree": checkAgree,
  });
  if (!isValid) return;
  const button = feedbackForm.querySelector('button[type="submit"]');
  button.disabled = true;
  const topicSelect = document.getElementById("feedback-topic");
  const payload = {
    name: document.getElementById("feedback-name").value.trim(),
    phone: document.getElementById("feedback-phone").value.trim(),
    email: document.getElementById("feedback-email").value.trim() || null,
    topic: topicSelect.options[topicSelect.selectedIndex].text,
    message: document.getElementById("feedback-message").value.trim(),
    agree: document.getElementById("feedback-agree").checked,
  };
  try {
    const response = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Не удалось отправить сообщение");
    showSuccess(payload.name, payload.topic, payload.phone);
    feedbackForm.reset();
  } catch (error) {
    const p = document.createElement("p");
    p.className = "notice notice--error";
    p.textContent = `Не удалось сохранить обращение: ${error.message}. Попробуйте повторить позже.`;
    feedbackResult.append(p);
  } finally { button.disabled = false; }
});

clearErrorsOnInput(feedbackForm);
