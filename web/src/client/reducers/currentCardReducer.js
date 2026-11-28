import { FETCH_CARD_DATA, SET_CARD_PROPERTIES } from '../actions';

// Holds the currently selected card's content ({ card_id, title, content,
// properties }) or null when the current selection is a dictionary word
// rather than a card.
//
// Saving a note's text answers with just { card_id, title, content }; its
// properties (key/value pairs, NotePropertiesPopup) aren't part of that, so
// they're kept from the copy already here.
export default (state = null, action) => {
    switch (action.type) {
        case FETCH_CARD_DATA: {
            const card = action.payload;
            if (card && state && card.card_id === state.card_id && card.properties === undefined && state.properties) {
                return { ...card, properties: state.properties };
            }
            return card;
        }
        case SET_CARD_PROPERTIES: {
            const { cardId, properties } = action.payload;
            return state && state.card_id === cardId ? { ...state, properties } : state;
        }
        default:
            return state;
    }
};
